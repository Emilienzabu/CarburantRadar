"""Read the hourly official Spanish national spreadsheet as REST-shaped rows."""
from datetime import datetime
import hashlib
from urllib.request import urlopen

from data_es import _fecha, _k

URL = "https://geoportalgasolineras.es/resources/files/preciosEESS_es.xls"
# Postal province codes are the same two-digit codes as in the REST service.
# Some codes are commonly confused with region numbers, so keep the mapping explicit.
REGIONS = {
    code: region for region, codes in {
        "01": "04 11 14 18 21 23 29 41", "02": "22 44 50", "03": "33",
        "04": "07", "05": "35 38", "06": "39", "07": "05 09 24 34 37 40 42 47 49",
        "08": "02 13 16 19 45", "09": "08 17 25 43", "10": "03 12 46",
        "11": "06 10", "12": "15 27 32 36", "13": "28", "14": "30",
        "15": "31", "16": "01 20 48", "17": "26", "18": "51", "19": "52",
    }.items() for code in codes.split()
}

def parse_xls(blob):
    import xlrd

    workbook = xlrd.open_workbook(file_contents=blob, on_demand=True)
    try:
        page = workbook.sheet_by_index(0)
        exported = datetime.strptime(str(page.cell_value(0, 1)).strip(), "%d/%m/%Y %H:%M")
        fecha = exported.strftime("%d/%m/%Y %H:%M:%S")
        if _fecha(fecha) is None:
            raise ValueError("Date espagnole invalide")
        cols = {_k(name): i for i, name in enumerate(page.row_values(3))}
        fields = {
            "Provincia": "provincia", "Municipio": "municipio", "Localidad": "localidad",
            "C.P.": "codigo postal", "Dirección": "direccion", "Longitud (WGS84)": "longitud",
            "Latitud": "latitud", "Rótulo": "rotulo", "Tipo Venta": "tipo venta", "Horario": "horario",
            "Precio Gasoleo A": "precio gasoleo a", "Precio Gasoleo Premium": "precio gasoleo premium",
            "Precio Gasolina 95 E5": "precio gasolina 95 e5", "Precio Gasolina 95 E10": "precio gasolina 95 e10",
            "Precio Gasolina 98 E5": "precio gasolina 98 e5", "Precio Bioetanol": "precio bioetanol",
            "Precio Gases licuados del petróleo": "precio gases licuados del petroleo",
        }
        missing = set(fields.values()) - cols.keys()
        if missing:
            raise ValueError("Colonnes absentes dans l’export national espagnol")
        rows = []
        for i in range(4, page.nrows):
            row = {key: str(page.cell_value(i, cols[col])).strip() for key, col in fields.items()}
            postal = row["C.P."].removesuffix(".0").zfill(5)
            province = postal[:2]
            if province not in REGIONS or not row["Dirección"] or not row["Latitud"] or not row["Longitud (WGS84)"]:
                continue
            row["C.P."] = postal
            row["IDProvincia"] = province
            row["IDCCAA"] = REGIONS[province]
            key = "|".join((postal, _k(row["Dirección"]), row["Latitud"], row["Longitud (WGS84)"]))
            row["IDEESS"] = "export-" + hashlib.sha256(key.encode()).hexdigest()[:20]
            rows.append(row)
        return {"Fecha": fecha, "ListaEESSPrecio": rows, "source": "geoportal-xls"}
    finally:
        workbook.release_resources()


def fetch():
    with urlopen(URL, timeout=25) as response:
        payload = response.read(16 * 1024 * 1024 + 1)
    if len(payload) > 16 * 1024 * 1024:
        raise ValueError("Export national espagnol trop volumineux")
    return parse_xls(payload)

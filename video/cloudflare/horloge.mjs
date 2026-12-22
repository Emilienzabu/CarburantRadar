// Adaptateur pour le Worker carburant-mcp. Aucun point d'entrée HTTP.
export async function horloge(event, envoyer, maintenant = Date.now()) {
  const date = new Date(event.scheduledTime);
  if (event.cron !== "40 6,16 * * *" || date.getUTCMinutes() !== 40) return;
  const creneau = new Map([[6, "matin"], [16, "soir"]]).get(date.getUTCHours());
  const age = maintenant - event.scheduledTime;
  if (!creneau || !Number.isFinite(age) || age < -60000 || age > 15 * 60000) return;
  await envoyer("/actions/workflows/video-du-jour.yml/dispatches", {
    ref: "main",
    inputs: {creneau, format: "planning", publier: "true",
      horloge: new Date(event.scheduledTime).toISOString()}
  });
}

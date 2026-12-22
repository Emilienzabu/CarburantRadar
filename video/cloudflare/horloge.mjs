// Adaptateur pour le Worker carburant-mcp. Aucun point d'entrée HTTP.
export async function horloge(event, envoyer, maintenant = Date.now()) {
  const creneau = new Map([["40 6 * * *", "matin"], ["40 16 * * *", "soir"]]).get(event.cron);
  const age = maintenant - event.scheduledTime;
  if (!creneau || !Number.isFinite(age) || age < -60000 || age > 15 * 60000) return;
  await envoyer("/actions/workflows/video-du-jour.yml/dispatches", {
    ref: "main",
    inputs: {creneau, format: "planning", publier: "true",
      horloge: new Date(event.scheduledTime).toISOString()}
  });
}

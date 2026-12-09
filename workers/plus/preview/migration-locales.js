(() => {
  const locales = {
    france: {
      lang:'fr', email:'Adresse e-mail', password:'Mot de passe', code:'Code de récupération (64 caractères)', reference:'Référence du dossier',
      login:'Se connecter', back:'Retour à CarburantRadar', create:'Créer un compte', forgot:'Mot de passe oublié',
      claimLink:'Récupérer mon ancien compte', reviewLink:'Je n’ai pas de code de récupération', appealLink:'Demander un réexamen',
      erase:'Supprimer mon compte de test', adopt:'Récupérer mes anciennes préférences', fresh:'Continuer sans les importer ici', loading:'Un instant…',
      invalid:'Vérifie les informations et réessaie.', invalid_credentials:'Adresse e-mail ou mot de passe incorrect.',
      verification_invalid:'Lien invalide, expiré ou déjà utilisé.', link_invalid:'Lien invalide, expiré ou déjà utilisé.',
      claim_invalid:'Code invalide, expiré ou déjà utilisé. Demande une nouvelle vérification si nécessaire.',
      rate_limited:'Trop de tentatives. Réessaie plus tard.', authentication_required:'Reconnecte-toi pour continuer.',
      historical_profile_unavailable:'Ce profil n’est pas disponible ou des données existent déjà pour ce pays.',
      erasure_pending:'La suppression est en cours. Contacte le support pour terminer.',
      unavailable:'Service momentanément indisponible. Réessaie plus tard.', accepted:'Si la demande est éligible, un lien sera envoyé.',
      reviewAccepted:'Conserve la référence. La vérification est manuelle. Ne communique jamais de mot de passe, jeton de session ou document sensible via ce formulaire.',
      claimAccepted:'Si le code a été accepté, consulte la boîte e-mail du compte puis choisis un nouveau mot de passe.',
      activated:'Compte activé. Tu peux te connecter.', resetDone:'Mot de passe modifié. Reconnecte-toi.', deleted:'Compte de test supprimé.',
      adopted:'Préférences historiques récupérées pour ce pays. Retourne à l’application.',freshDone:'Ce pays démarre sans préférences historiques. Elles restent conservées pour un autre pays.',
      flows:{
        inscription:['Créer un compte','Indique ton adresse de test pour recevoir un lien de vérification.','Envoyer le lien'],
        recuperation:['Mot de passe oublié','Indique l’adresse du compte sécurisé.','Envoyer le lien'],
        historique:['Récupérer mon ancien compte','Saisis le code reçu après vérification indépendante. Ce n’est ni ton ancien mot de passe ni une session. Un lien e-mail sera ensuite nécessaire.','Vérifier le code'],
        review:['Demander une vérification','La boîte e-mail seule ne suffit pas. Reçois une référence pour faire examiner une preuve de contrôle antérieur par le support habilité.','Créer un dossier'],
        appeal:['Demander un réexamen','Indique la référence du dossier refusé. Une autre personne habilitée réexaminera les preuves.','Demander un réexamen'],
        suppression:['Demander la suppression','Saisis ton mot de passe actuel pour recevoir un lien.','Envoyer le lien'],
        verify:['Confirmer mon inscription','Saisis l’adresse qui a reçu le lien et choisis un mot de passe.','Activer mon compte'],
        reset:['Nouveau mot de passe','Choisis un nouveau mot de passe. Les anciennes sessions seront fermées.','Enregistrer'],
        delete:['Supprimer mon compte','Confirme la suppression définitive des données de test.','Supprimer mon compte'],
        adopt:['Récupérer mes préférences historiques','Aucun pays n’a pu être identifié avec certitude. Copie ces préférences dans la version actuelle, sans écraser de données existantes.','Récupérer dans cette version'],
        fresh:['Commencer avec un profil vide','Les anciennes préférences restent conservées. Tu pourras encore les récupérer dans un autre pays.','Continuer sans importer']
      }
    },
    espagne: {
      lang:'es', email:'Correo electrónico', password:'Contraseña', code:'Código de recuperación (64 caracteres)', reference:'Referencia del caso',
      login:'Iniciar sesión', back:'Volver a CarburantRadar', create:'Crear cuenta', forgot:'He olvidado mi contraseña',
      claimLink:'Recuperar mi cuenta antigua', reviewLink:'No tengo código de recuperación', appealLink:'Solicitar una revisión',
      erase:'Eliminar mi cuenta de prueba', adopt:'Recuperar mis preferencias antiguas',fresh:'Continuar sin importarlas aquí', loading:'Un momento…',
      invalid:'Comprueba los datos e inténtalo de nuevo.', invalid_credentials:'Correo electrónico o contraseña incorrectos.',
      verification_invalid:'Enlace inválido, caducado o utilizado.', link_invalid:'Enlace inválido, caducado o utilizado.',
      claim_invalid:'Código inválido, caducado o utilizado. Solicita otra verificación si es necesario.',
      rate_limited:'Demasiados intentos. Inténtalo más tarde.', authentication_required:'Inicia sesión para continuar.',
      historical_profile_unavailable:'Este perfil no está disponible o ya existen datos para este país.',
      erasure_pending:'La eliminación está pendiente. Contacta con soporte.',
      unavailable:'Servicio no disponible temporalmente. Inténtalo más tarde.', accepted:'Si la solicitud cumple los requisitos, recibirás un enlace.',
      reviewAccepted:'Guarda la referencia. La verificación es manual. Nunca envíes contraseñas, sesiones ni documentos sensibles mediante este formulario.',
      claimAccepted:'Si se aceptó el código, consulta el correo de la cuenta y elige una contraseña nueva.',
      activated:'Cuenta activada. Ya puedes iniciar sesión.', resetDone:'Contraseña cambiada. Inicia sesión de nuevo.', deleted:'Cuenta de prueba eliminada.',
      adopted:'Preferencias recuperadas para este país. Vuelve a la aplicación.',freshDone:'Este país empieza sin preferencias antiguas. Se conservan para otro país.',
      flows:{
        inscription:['Crear cuenta','Introduce tu correo de prueba para recibir un enlace de verificación.','Enviar enlace'],
        recuperation:['Recuperar contraseña','Introduce el correo de la cuenta segura.','Enviar enlace'],
        historique:['Recuperar mi cuenta antigua','Introduce el código recibido tras la revisión independiente. No es tu contraseña antigua ni una sesión. Debes confirmar el correo después.','Verificar código'],
        review:['Solicitar verificación','El correo por sí solo no demuestra la propiedad. Recibe una referencia para que soporte autorizado revise una prueba previa de control.','Crear caso'],
        appeal:['Solicitar revisión','Introduce la referencia del caso rechazado. Otra persona autorizada revisará las pruebas.','Solicitar revisión'],
        suppression:['Solicitar eliminación','Introduce tu contraseña actual para recibir un enlace.','Enviar enlace'],
        verify:['Confirmar registro','Introduce el correo que recibió el enlace y elige una contraseña.','Activar cuenta'],
        reset:['Nueva contraseña','Elige una contraseña nueva. Se cerrarán las sesiones anteriores.','Guardar'],
        delete:['Eliminar cuenta','Confirma la eliminación definitiva de los datos de prueba.','Eliminar cuenta'],
        adopt:['Recuperar preferencias antiguas','No se pudo identificar el país. Copia las preferencias a esta versión sin sobrescribir datos existentes.','Recuperar en esta versión'],
        fresh:['Empezar con un perfil vacío','Las preferencias antiguas se conservan. Podrás recuperarlas en otro país.','Continuar sin importar']
      }
    },
    italie: {
      lang:'it', email:'Indirizzo e-mail', password:'Password', code:'Codice di recupero (64 caratteri)', reference:'Riferimento della pratica',
      login:'Accedi', back:'Torna a CarburantRadar', create:'Crea account', forgot:'Password dimenticata',
      claimLink:'Recupera il mio vecchio account', reviewLink:'Non ho un codice di recupero', appealLink:'Richiedi un riesame',
      erase:'Elimina il mio account di prova', adopt:'Recupera le mie vecchie preferenze',fresh:'Continua senza importarle qui', loading:'Un momento…',
      invalid:'Controlla i dati e riprova.', invalid_credentials:'E-mail o password non corrette.',
      verification_invalid:'Link non valido, scaduto o già usato.', link_invalid:'Link non valido, scaduto o già usato.',
      claim_invalid:'Codice non valido, scaduto o già usato. Richiedi una nuova verifica se necessario.',
      rate_limited:'Troppi tentativi. Riprova più tardi.', authentication_required:'Accedi per continuare.',
      historical_profile_unavailable:'Profilo non disponibile o sono già presenti dati per questo paese.',
      erasure_pending:'Eliminazione in corso. Contatta il supporto.',
      unavailable:'Servizio temporaneamente non disponibile. Riprova più tardi.', accepted:'Se la richiesta è idonea, riceverai un link.',
      reviewAccepted:'Conserva il riferimento. La verifica è manuale. Non inviare password, sessioni o documenti sensibili tramite questo modulo.',
      claimAccepted:'Se il codice è stato accettato, controlla la casella e-mail e scegli una nuova password.',
      activated:'Account attivato. Ora puoi accedere.', resetDone:'Password modificata. Accedi di nuovo.', deleted:'Account di prova eliminato.',
      adopted:'Preferenze recuperate per questo paese. Torna all’applicazione.',freshDone:'Questo paese inizia senza preferenze precedenti, che restano conservate per un altro paese.',
      flows:{
        inscription:['Crea account','Inserisci l’e-mail di prova per ricevere un link di verifica.','Invia link'],
        recuperation:['Password dimenticata','Inserisci l’e-mail dell’account sicuro.','Invia link'],
        historique:['Recupera il mio vecchio account','Inserisci il codice ricevuto dopo una verifica indipendente. Non è la vecchia password né una sessione. Occorre confermare l’e-mail.','Verifica codice'],
        review:['Richiedi una verifica','La sola e-mail non è una prova di proprietà. Ottieni un riferimento per far esaminare una prova precedente di controllo dal supporto autorizzato.','Crea pratica'],
        appeal:['Richiedi un riesame','Inserisci il riferimento della pratica respinta. Un’altra persona autorizzata riesaminerà le prove.','Richiedi riesame'],
        suppression:['Richiedi eliminazione','Inserisci la password attuale per ricevere un link.','Invia link'],
        verify:['Conferma registrazione','Inserisci l’e-mail che ha ricevuto il link e scegli una password.','Attiva account'],
        reset:['Nuova password','Scegli una nuova password. Le sessioni precedenti saranno chiuse.','Salva'],
        delete:['Elimina account','Conferma l’eliminazione definitiva dei dati di prova.','Elimina account'],
        adopt:['Recupera preferenze precedenti','Non è stato possibile identificare il paese. Copia le preferenze in questa versione senza sovrascrivere dati esistenti.','Recupera in questa versione'],
        fresh:['Inizia con un profilo vuoto','Le preferenze precedenti restano conservate. Potrai recuperarle in un altro paese.','Continua senza importare']
      }
    }
  };
  const country = location.pathname.split('/')[1];
  window.crMigrationCountry = Object.hasOwn(locales, country) ? country : 'france';
  const text = locales[window.crMigrationCountry];
  if (document.documentElement.dataset.accountProxy) {
    const live = {
      france: ['Supprimer mon compte', 'Compte supprimé.', 'Indique ton adresse pour recevoir un lien de vérification.', 'Confirme la suppression définitive de ton compte.'],
      espagne: ['Eliminar mi cuenta', 'Cuenta eliminada.', 'Introduce tu correo para recibir un enlace de verificación.', 'Confirma la eliminación definitiva de tu cuenta.'],
      italie: ['Elimina il mio account', 'Account eliminato.', 'Inserisci la tua e-mail per ricevere un link di verifica.', 'Conferma l’eliminazione definitiva del tuo account.'],
    };
    const [erase, deleted, signupIntro, deleteIntro] = live[window.crMigrationCountry];
    Object.assign(text, {erase, deleted});
    text.flows.inscription[1] = signupIntro;
    text.flows.delete[1] = deleteIntro;
  }
  window.crMigrationText = text;
})();

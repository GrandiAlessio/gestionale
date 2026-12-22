# Gestionale web su OneDrive: messa in funzione

Lo fai una volta sola (circa 15 minuti). Dopo, il gestionale si apre da un indirizzo web
su PC e telefono, e tutti i dati stanno nella cartella **OneDrive › Gestionale**.

---

## 1. Pubblica l'app su GitHub Pages (gratis)

1. Crea un account su https://github.com (se non ce l'hai).
2. In alto a destra **+ › New repository**
   - Repository name: `gestionale`
   - Lascialo **Public** (GitHub Pages gratuito lo richiede: nel codice non ci sono dati né password, i tuoi dati restano su OneDrive)
   - **Create repository**
3. Nella pagina del repository clicca **uploading an existing file**, trascina **tutto il contenuto** della cartella `gestionale-web` (compresa la cartella `lib`), poi **Commit changes**.
4. **Settings › Pages** › Source: **Deploy from a branch** › Branch: `main`, cartella `/ (root)` › **Save**.
5. Dopo 1-2 minuti l'app è su: `https://TUONOMEUTENTE.github.io/gestionale/`
   (lo vedi in alto nella pagina Settings › Pages). **Copia questo indirizzo esatto**, con la `/` finale.

## 2. Registra l'app su Microsoft Entra (fa parte del tuo Microsoft 365)

1. Vai su https://entra.microsoft.com ed entra con il tuo account Microsoft 365.
2. Nella barra di ricerca in alto scrivi **Registrazioni app**, aprila e premi **+ Nuova registrazione**
   (dal menu: Entra ID / Identità › Applicazioni › Registrazioni app)
   - Nome: `Gestionale`
   - Tipi di account supportati: **Solo account in questa directory organizzativa**
   - URI di reindirizzamento: piattaforma **Applicazione a pagina singola (SPA)**, indirizzo: quello del punto 1.5
     (es. `https://tuonomeutente.github.io/gestionale/`)
   - **Registra**
3. Nella pagina che si apre copia e tieni da parte:
   - **ID applicazione (client)**
   - **ID della directory (tenant)**
4. Menu **Autorizzazioni API › + Aggiungi un'autorizzazione › Microsoft Graph › Autorizzazioni delegate**:
   spunta **Files.ReadWrite** › **Aggiungi autorizzazioni**.
   Poi premi **Concedi consenso amministratore per …** e conferma (sei l'amministratore del tuo Microsoft 365).

## 3. Primo avvio

1. Apri l'indirizzo del punto 1.5 sul PC.
2. Incolla **ID applicazione** e **ID directory**, lascia la cartella `Gestionale`, **Continua**.
3. **Accedi con Microsoft**. Al primo accesso il gestionale crea la cartella `Gestionale` nel tuo OneDrive.
4. Vai in **Impostazioni** e inserisci i tuoi dati (P.IVA prima di tutto).

**Sul telefono:** apri lo stesso indirizzo (Safari su iPhone, Chrome su Android), inserisci gli stessi due codici e accedi.
Poi **Condividi › Aggiungi alla schermata Home** (iPhone) oppure **⋮ › Aggiungi a schermata Home / Installa app** (Android):
diventa un'icona come un'app.

> Per non reinserire i codici su ogni dispositivo puoi scriverli nel file `config.js` (su GitHub: apri il file › matita › incolla › Commit).
> Non sono password: senza il tuo login Microsoft non danno accesso a niente.

---

## Cosa c'è nella cartella OneDrive › Gestionale

| Cartella / file | Contenuto |
|---|---|
| `dati.json` | fatture (riepilogo), movimenti banca, note spese, clienti, impostazioni |
| `fatture/emesse/ANNO/`, `fatture/ricevute/ANNO/` | gli XML/P7M originali |
| `ricevute/ANNO/` | foto e PDF delle ricevute delle note spese |
| `export/` | i pacchetti ZIP per il commercialista (li condividi da OneDrive) |
| `backup/` | una copia di `dati.json` per ogni giorno di utilizzo |

Non modificare a mano `dati.json`. Se qualcosa va storto, nella cartella `backup` c'è la copia del giorno prima:
rinominala in `dati.json` e mettila al posto di quella attuale.

## Uso da due dispositivi insieme
Ogni salvataggio controlla se nel frattempo l'altro dispositivo ha salvato: in quel caso ricarica i dati e
applica la tua modifica sopra, senza perdere nulla. Quando torni sull'app i dati si aggiornano da soli.

## Modalità prova
Al primo avvio c'è il link "provalo senza account": i dati restano solo in quel browser. Utile per fare pratica.
Si esce da Impostazioni › Esci dalla prova.

## Aggiornamenti
Se ti mando una nuova versione, su GitHub carica di nuovo i file (stessa procedura del punto 1.3):
sostituiscono i vecchi, i dati su OneDrive non vengono toccati.

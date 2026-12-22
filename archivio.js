/* Archivio dati: OneDrive (Microsoft Graph) oppure modalità prova (solo in questo browser). */
(function (root) {
  "use strict";
  const GRAPH = "https://graph.microsoft.com/v1.0";
  const SCOPES = ["Files.ReadWrite", "User.Read"];

  class Conflitto extends Error {}

  // -------------------------------------------------------------- OneDrive
  class OneDrive {
    constructor(cfg) {
      this.cfg = cfg;
      this.cartella = (cfg.cartella || "Gestionale").replace(/^\/+|\/+$/g, "");
      this.msal = new msal.PublicClientApplication({
        auth: {
          clientId: cfg.clientId,
          authority: "https://login.microsoftonline.com/" + (cfg.tenantId || "common"),
          redirectUri: location.origin + location.pathname,
        },
        cache: { cacheLocation: "localStorage" },
      });
    }
    async avvia() {
      await this.msal.initialize();
      const r = await this.msal.handleRedirectPromise();
      if (r && r.account) this.msal.setActiveAccount(r.account);
      const acc = this.msal.getActiveAccount() || this.msal.getAllAccounts()[0];
      if (!acc) return false;
      this.msal.setActiveAccount(acc);
      this.utente = acc.name || acc.username;
      return true;
    }
    accedi() { return this.msal.loginRedirect({ scopes: SCOPES, prompt: "select_account" }); }
    esci() { return this.msal.logoutRedirect(); }
    async token() {
      try {
        return (await this.msal.acquireTokenSilent({ scopes: SCOPES })).accessToken;
      } catch (e) {
        await this.msal.acquireTokenRedirect({ scopes: SCOPES });
        throw new Error("Accesso in corso…");
      }
    }
    url(percorso, suffisso = "") {
      const p = (this.cartella + "/" + percorso).split("/").filter(Boolean).map(encodeURIComponent).join("/");
      return `${GRAPH}/me/drive/root:/${p}${suffisso ? ":" + suffisso : ""}`;
    }
    async req(method, url, opts = {}) {
      const headers = { Authorization: "Bearer " + (await this.token()), ...(opts.headers || {}) };
      const r = await fetch(url, { method, headers, body: opts.body });
      if (r.status === 412) throw new Conflitto("dati modificati da un altro dispositivo");
      if (r.status === 404 && opts.null404) return null;
      if (!r.ok) {
        let msg = r.status + " " + r.statusText;
        try { const j = await r.json(); msg = (j.error && j.error.message) || msg; } catch (e) { /* */ }
        throw new Error("OneDrive: " + msg);
      }
      return r;
    }
    async scarica(it, percorso) {
      try {
        const r = await fetch(it["@microsoft.graph.downloadUrl"]);
        if (r.ok) return r;
      } catch (e) { /* riprova sotto */ }
      return this.req("GET", this.url(percorso, "/content"));
    }
    async info(percorso) {
      const r = await this.req("GET", this.url(percorso), { null404: true });
      return r ? r.json() : null;
    }
    async leggiJson(percorso) {
      const it = await this.info(percorso);
      if (!it) return null;
      const r = await this.scarica(it, percorso);
      return { dati: await r.json(), etag: it.eTag };
    }
    async scriviJson(percorso, obj, etag) {
      const headers = { "Content-Type": "application/json" };
      if (etag) headers["If-Match"] = etag;
      const r = await this.req("PUT", this.url(percorso, "/content"), { body: JSON.stringify(obj), headers });
      return (await r.json()).eTag;
    }
    async salvaFile(percorso, blob) {
      if (blob.size <= 3.5 * 1024 * 1024) {
        await this.req("PUT", this.url(percorso, "/content"), { body: blob, headers: { "Content-Type": blob.type || "application/octet-stream" } });
        return;
      }
      const s = await (await this.req("POST", this.url(percorso, "/createUploadSession"), {
        body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "replace" } }), headers: { "Content-Type": "application/json" },
      })).json();
      const CH = 5 * 320 * 1024;
      for (let i = 0; i < blob.size; i += CH) {
        const fine = Math.min(i + CH, blob.size);
        const r = await fetch(s.uploadUrl, { method: "PUT", body: blob.slice(i, fine), headers: { "Content-Range": `bytes ${i}-${fine - 1}/${blob.size}` } });
        if (!r.ok) throw new Error("Caricamento interrotto (" + r.status + ")");
      }
    }
    async leggiFile(percorso) {
      const it = await this.info(percorso);
      if (!it) throw new Error("File non trovato su OneDrive: " + percorso);
      return (await this.scarica(it, percorso)).blob();
    }
    async linkFile(percorso) {
      const it = await this.info(percorso);
      if (!it) throw new Error("File non trovato su OneDrive: " + percorso);
      return it.webUrl;
    }
    async eliminaFile(percorso) {
      await this.req("DELETE", this.url(percorso), { null404: true });
    }
  }

  // -------------------------------------------------------------- Prova
  class Prova {
    constructor() { this.utente = "Modalità prova"; this.file = new Map(); this.prova = true; }
    async avvia() { return true; }
    accedi() {}
    esci() { localStorage.removeItem("gestionale_modo"); location.href = location.pathname; }
    async leggiJson() {
      const s = localStorage.getItem("gestionale_prova");
      return s ? { dati: JSON.parse(s), etag: "x" } : null;
    }
    async scriviJson(p, obj) { localStorage.setItem("gestionale_prova", JSON.stringify(obj)); return "x"; }
    async salvaFile(p, blob) { this.file.set(p, blob); }
    async leggiFile(p) { if (!this.file.has(p)) throw new Error("In modalità prova i file restano solo finché non ricarichi la pagina."); return this.file.get(p); }
    async linkFile(p) { return URL.createObjectURL(await this.leggiFile(p)); }
    async eliminaFile(p) { this.file.delete(p); }
  }

  root.Archivio = { OneDrive, Prova, Conflitto };
})(window);

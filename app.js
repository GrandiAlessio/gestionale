/* Gestionale ditta individuale - interfaccia */
(function () {
  "use strict";
  const L = window.Logica, F = window.FatturaPA;
  const $ = s => document.querySelector(s);
  const h = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
  const eur = v => fmt.format(Number(v) || 0);
  const dIta = s => (s && /^\d{4}-\d{2}-\d{2}/.test(s)) ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : (s || "");
  const num = s => { const v = parseFloat(String(s == null ? "" : s).replace(",", ".")); return isFinite(v) ? v : 0; };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const sum = (a, k) => L.r2(a.reduce((t, x) => t + (Number(x[k]) || 0), 0));
  const sel = (v, o) => (String(v) === String(o) ? "selected" : "");
  const tag = s => `<span class="tag ${h(s.replace(" ", "-"))}">${h(s)}</span>`;
  const nomeFile = s => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w.\-]+/g, "_").slice(0, 80);

  const DEFAULT_IMP = {
    denominazione: "", nome: "", cognome: "", piva: "", cf: "", indirizzo: "", cap: "", comune: "", provincia: "",
    regime: "RF01", iban: "", tariffa_km: "0.00", pagate_fino: "2025", prossimo_numero: "1", progressivo_invio: "1", giorni_pagamento: "30",
    mappa_banca: null,
  };
  const vuoto = () => ({ versione: 1, impostazioni: { ...DEFAULT_IMP }, clienti: [], fatture: [], movimenti: [], spese: [] });

  let A = null, D = null, ETAG = null, IMPORT = null;

  // ================================================================ utilità UI
  function busy(msg) {
    const b = $("#busy");
    if (msg) { b.querySelector("span").textContent = msg; b.hidden = false; } else b.hidden = true;
  }
  function toast(msg, err) {
    const t = document.createElement("div");
    t.className = "toast" + (err ? " err" : "");
    t.textContent = msg;
    $("#toasts").appendChild(t);
    setTimeout(() => t.remove(), err ? 8000 : 4000);
  }
  async function prova(fn, msg) {
    try { if (msg) busy(msg); return await fn(); }
    catch (e) { console.error(e); toast(e.message || String(e), true); }
    finally { busy(); }
  }
  function scaricaBlob(blob, nome) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  const vai = (r) => { location.hash = r; };
  const leggiFileInput = f => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; r.readAsArrayBuffer(f); });

  async function comprimiImmagine(file) {
    if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      const sc = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      const b = await new Promise(r => c.toBlob(r, "image/jpeg", 0.85));
      return b && b.size < file.size ? b : file;
    } catch (e) { return file; }
  }

  // ================================================================ dati
  async function carica() {
    const r = await A.leggiJson("dati.json");
    if (r) {
      D = r.dati; ETAG = r.etag;
      D.impostazioni = { ...DEFAULT_IMP, ...(D.impostazioni || {}) };
      for (const k of ["clienti", "fatture", "movimenti", "spese"]) D[k] = D[k] || [];
      backupGiornaliero();
    } else {
      D = vuoto(); ETAG = await A.scriviJson("dati.json", D, null);
    }
  }
  async function backupGiornaliero() {
    if (A.prova) return;
    const oggi = L.oggi(), k = "gestionale_backup_" + A.utente;
    if (localStorage.getItem(k) === oggi) return;
    try {
      await A.salvaFile(`backup/dati_${oggi}.json`, new Blob([JSON.stringify(D)], { type: "application/json" }));
      localStorage.setItem(k, oggi);
    } catch (e) { console.warn("backup", e); }
  }
  /** Applica una modifica ai dati e salva su OneDrive; se un altro dispositivo ha salvato nel frattempo, ricarica e riapplica. */
  async function modifica(fn) {
    const r = fn(D);
    try {
      ETAG = await A.scriviJson("dati.json", D, ETAG);
    } catch (e) {
      if (!(e instanceof Archivio.Conflitto)) throw e;
      await carica();
      const r2 = fn(D);
      ETAG = await A.scriviJson("dati.json", D, ETAG);
      toast("Dati aggiornati anche con le modifiche fatte da un altro dispositivo.");
      return r2;
    }
    return r;
  }
  const fatture = () => L.statoFatture(D);
  const imp = () => D.impostazioni;

  // ================================================================ router
  const VISTE = {};
  function rotta() {
    const [p, q] = (location.hash.replace(/^#\/?/, "") || "cruscotto").split("?");
    return { nome: p || "cruscotto", par: Object.fromEntries(new URLSearchParams(q || "")) };
  }
  function render() {
    if (!D) return;
    const { nome, par } = rotta();
    const v = VISTE[nome] || VISTE.cruscotto;
    document.querySelectorAll("nav a").forEach(a => a.classList.toggle("on", a.dataset.v === (v.menu || nome)));
    document.body.classList.toggle("stampa", nome === "stampa");
    try {
      $("#main").innerHTML = v.html(par);
      if (v.dopo) v.dopo(par);
    } catch (e) { console.error(e); $("#main").innerHTML = `<div class="card err">Errore: ${h(e.message)}</div>`; }
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", render);

  // ================================================================ CRUSCOTTO
  VISTE.cruscotto = {
    html(par) {
      const anno = par.anno || String(new Date().getFullYear());
      const fs = fatture();
      const em = fs.filter(f => f.tipo === "emessa" && f.data.startsWith(anno));
      const ric = fs.filter(f => f.tipo === "ricevuta" && f.data.startsWith(anno));
      const ordina = (a, b) => ((a.scadenza || a.data) > (b.scadenza || b.data) ? 1 : -1);
      const aperte = em.filter(f => f.residuo > 0).sort(ordina);
      const daPag = ric.filter(f => f.residuo > 0).sort(ordina);
      const nMov = D.movimenti.filter(m => !m.fattura_id && !m.categoria).length;
      const sp = D.spese.filter(s => s.data.startsWith(anno));
      const mesi = Array.from({ length: 12 }, () => [0, 0]);
      em.forEach(f => mesi[+f.data.slice(5, 7) - 1][0] += f.imponibile);
      ric.forEach(f => mesi[+f.data.slice(5, 7) - 1][1] += f.imponibile);
      const mx = Math.max(1, ...mesi.flat());
      const nomiM = ["Gen", "Feb", "Mar", "Apr", "Mag", "Giu", "Lug", "Ago", "Set", "Ott", "Nov", "Dic"];
      const anni = []; for (let y = new Date().getFullYear(); y > new Date().getFullYear() - 6; y--) anni.push(y);
      return `
      <div class="row between"><h1>Cruscotto ${h(anno)}</h1>
        <select onchange="location.hash='#/cruscotto?anno='+this.value">${anni.map(y => `<option ${sel(y, anno)}>${y}</option>`).join("")}</select></div>
      ${!imp().piva ? `<div class="card avviso">Prima cosa: inserisci i tuoi dati in <a href="#/impostazioni">Impostazioni</a>, così il gestionale riconosce le fatture emesse e ricevute.</div>` : ""}
      <div class="kpis">
        <div class="card kpi"><div class="l">Fatturato (imponibile)</div><div class="v">${eur(sum(em, "imponibile"))}</div><div class="mut">${em.length} fatture emesse</div></div>
        <div class="card kpi"><div class="l">Acquisti (imponibile)</div><div class="v">${eur(sum(ric, "imponibile"))}</div><div class="mut">${ric.length} fatture ricevute</div></div>
        <div class="card kpi"><div class="l">Saldo IVA indicativo</div><div class="v">${eur(sum(em, "iva") - sum(ric, "iva"))}</div><div class="mut">debito − credito</div></div>
        <div class="card kpi"><div class="l">Da incassare</div><div class="v">${eur(sum(aperte, "residuo"))}</div><div class="mut">${aperte.length} fatture aperte</div></div>
        <div class="card kpi"><div class="l">Note spese</div><div class="v">${eur(sum(sp, "importo"))}</div><div class="mut">${sp.length} spese</div></div>
      </div>
      <div class="card"><b>Imponibile per mese</b> <span class="mut legenda"><i class="b1"></i>vendite <i class="b2"></i>acquisti</span>
        <div class="bars">${mesi.map((m, i) => `<div class="m"><div class="pair"><div class="b b1" style="height:${(m[0] / mx * 100).toFixed(1)}%" title="${eur(m[0])}"></div><div class="b b2" style="height:${(m[1] / mx * 100).toFixed(1)}%" title="${eur(m[1])}"></div></div><span class="mut">${nomiM[i]}</span></div>`).join("")}</div></div>
      <div class="due">
        <div class="card"><h2>Da incassare ${h(anno)}</h2>${aperte.length ? `<table><tr><th>Scad./data</th><th>Cliente</th><th class="n">Residuo</th><th></th></tr>${aperte.slice(0, 10).map(f => `<tr><td>${dIta(f.scadenza || f.data)}</td><td><a href="#/fattura?id=${f.id}">${h(f.controparte)}</a> <span class="mut">n. ${h(f.numero)}</span></td><td class="n">${eur(f.residuo)}</td><td>${tag(f.stato)}</td></tr>`).join("")}</table>${aperte.length > 10 ? `<p><a href="#/fatture?tipo=emessa&anno=${anno}">Tutte le ${aperte.length} fatture da incassare →</a></p>` : ""}` : `<p class="mut">Nessuna fattura aperta.</p>`}</div>
        <div class="card"><h2>Fornitori da pagare ${h(anno)}</h2>${daPag.length ? `<table><tr><th>Scad./data</th><th>Fornitore</th><th class="n">Residuo</th><th></th></tr>${daPag.slice(0, 10).map(f => `<tr><td>${dIta(f.scadenza || f.data)}</td><td><a href="#/fattura?id=${f.id}">${h(f.controparte)}</a> <span class="mut">n. ${h(f.numero)}</span></td><td class="n">${eur(f.residuo)}</td><td>${tag(f.stato)}</td></tr>`).join("")}</table>${daPag.length > 10 ? `<p><a href="#/fatture?tipo=ricevuta&anno=${anno}">Tutte le ${daPag.length} fatture da pagare →</a></p>` : ""}` : `<p class="mut">Niente da pagare.</p>`}
        ${nMov ? `<p><a href="#/banca">${nMov} movimenti bancari da abbinare o classificare →</a></p>` : ""}</div>
      </div>`;
    },
  };

  // ================================================================ FATTURE
  VISTE.fatture = {
    html(par) {
      const tipo = par.tipo || "emessa";
      const anni = [...new Set(D.fatture.map(f => f.data.slice(0, 4)))].sort().reverse();
      let lista = fatture().filter(f => f.tipo === tipo && (!par.anno || f.data.startsWith(par.anno)) && (!par.stato || f.stato === par.stato));
      lista.sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : (a.numero < b.numero ? 1 : -1)));
      const q = (k, v) => "#/fatture?" + new URLSearchParams({ ...par, tipo, [k]: v }).toString();
      return `
      <div class="row between"><h1>Fatture ${tipo === "emessa" ? "emesse" : "ricevute"}</h1>
        <div class="row"><a class="btn ${tipo === "emessa" ? "" : "sec"}" href="#/fatture?tipo=emessa">Emesse</a><a class="btn ${tipo === "ricevuta" ? "" : "sec"}" href="#/fatture?tipo=ricevuta">Ricevute</a><a class="btn sec" href="#/nuovafattura">+ Nuova</a></div></div>
      <div class="card">
        <div class="row"><label class="btn">Importa da Aruba (XML, P7M, ZIP o report Excel)<input type="file" id="fileFatture" multiple accept=".xml,.p7m,.zip,.xlsx,.xls" hidden></label>
        <select id="tipoImport"><option value="auto">Riconosci da P.IVA</option><option value="emessa">Sono emesse</option><option value="ricevuta">Sono ricevute</option></select></div>
        <p class="mut">Va bene il report Excel di Aruba (pulsante Esporta: importi, clienti, numeri) oppure i file delle fatture (seleziona → Scarica XML/originale: in più salva le righe e il file per il commercialista). Puoi caricare prima il report e poi gli XML: le fatture già presenti vengono completate, non duplicate.</p></div>
      <div class="row filtri">
        <select onchange="location.hash=this.value"><option value="${q("anno", "")}">Tutti gli anni</option>${anni.map(y => `<option value="${q("anno", y)}" ${sel(y, par.anno)}>${y}</option>`).join("")}</select>
        <select onchange="location.hash=this.value"><option value="${q("stato", "")}">Tutti gli stati</option>${["aperta", "scaduta", "parziale", "pagata", "nota credito"].map(s => `<option value="${q("stato", s)}" ${sel(s, par.stato)}>${s}</option>`).join("")}</select></div>
      <div class="lista">${lista.map(f => `
        <a class="riga" href="#/fattura?id=${f.id}">
          <div class="c1"><b>${h(f.controparte)}</b><div class="mut">n. ${h(f.numero)} · ${dIta(f.data)}${f.tipo_documento !== "TD01" ? " · " + h(f.tipo_documento) : ""}</div><div class="mut descr">${h(f.descrizione)}</div></div>
          <div class="c2"><b>${eur(f.totale)}</b><div class="mut">imp. ${eur(f.imponibile)}</div>${tag(f.stato)}</div></a>`).join("") || `<p class="mut card">Nessuna fattura. Importale da Aruba qui sopra.</p>`}</div>
      ${lista.length ? `<div class="card totali">Totale ${lista.length} fatture: imponibile <b>${eur(sum(lista, "imponibile"))}</b> · IVA <b>${eur(sum(lista, "iva"))}</b> · totale <b>${eur(sum(lista, "totale"))}</b></div>` : ""}`;
    },
    dopo() { $("#fileFatture").onchange = e => importaFatture([...e.target.files], $("#tipoImport").value); },
  };

  async function importaFatture(files, forza) {
    await prova(async () => {
      const voci = [], report = [];
      for (const f of files) {
        if (/\.zip$/i.test(f.name)) {
          const z = await JSZip.loadAsync(await leggiFileInput(f));
          for (const n of Object.keys(z.files)) {
            const zf = z.files[n];
            if (zf.dir) continue;
            if (/\.xlsx?$/i.test(n)) { report.push({ nome: n.split("/").pop(), buf: await zf.async("uint8array") }); continue; }
            if (!/\.(xml|p7m)$/i.test(n) || F.eNotifica(n)) continue;
            voci.push({ nome: n.split("/").pop(), buf: await zf.async("uint8array") });
          }
        } else if (/\.xlsx?$/i.test(f.name)) {
          report.push({ nome: f.name, buf: new Uint8Array(await leggiFileInput(f)) });
        } else if (/\.(xml|p7m)$/i.test(f.name) && !F.eNotifica(f.name)) {
          voci.push({ nome: f.name, buf: new Uint8Array(await leggiFileInput(f)) });
        }
      }
      const mia = imp().piva.replace(/\D/g, "");
      const K = f => [f.tipo, f.numero, f.data, f.piva_controparte].join("|");
      const esistenti = new Map(D.fatture.map(f => [K(f), f]));
      const chiavi = new Set(esistenti.keys());
      const nuove = [], nuoviClienti = [], errori = [], completate = [];
      let doppie = 0, i = 0;
      for (const r of report) {
        try {
          const wb = XLSX.read(r.buf, { type: "array", cellDates: true });
          let trovato = false;
          for (const sn of wb.SheetNames) {
            const rows = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: true, defval: "" });
            const rep = L.leggiReportAruba(rows);
            if (!rep) continue;
            trovato = true;
            for (const f of rep.fatture) {
              const k = K(f);
              if (chiavi.has(k)) {
                const ex = esistenti.get(k);
                if (ex && !ex.modalita && f.modalita) completate.push({ k, modalita: f.modalita, soloDati: true }); else doppie++;
                continue;
              }
              chiavi.add(k);
              const { codice_destinatario, ...rec } = f;
              nuove.push({ id: uid(), ...rec, file: "", generata: false });
              if (f.tipo === "emessa" && f.controparte) nuoviClienti.push({ denominazione: f.controparte, piva: /^\d{11}$/.test(f.piva_controparte) ? f.piva_controparte : "", cf: /^\d{11}$/.test(f.piva_controparte) ? "" : f.piva_controparte, paese: "IT", nazione: "IT", codice_destinatario: codice_destinatario === "0000000" ? "" : codice_destinatario });
            }
          }
          if (!trovato) errori.push(`${r.nome}: non è un report fatture di Aruba`);
        } catch (e) { errori.push(`${r.nome}: ${e.message}`); }
      }
      for (const v of voci) {
        busy(`Importo ${++i} di ${voci.length}…`);
        try {
          const docs = F.leggiFattura(F.estraiXml(v.buf));
          let salvato = null;
          for (const d of docs) {
            let tipo = forza;
            if (tipo === "auto") {
              if (mia && d.cedente.piva.replace(/\D/g, "") === mia) tipo = "emessa";
              else if (mia && d.cessionario.piva.replace(/\D/g, "") === mia) tipo = "ricevuta";
              else throw new Error("non so se è emessa o ricevuta: inserisci la tua P.IVA in Impostazioni");
            }
            const cp = tipo === "emessa" ? d.cessionario : d.cedente;
            const k = [tipo, d.numero, d.data, cp.piva || cp.cf].join("|");
            const percorso = `fatture/${tipo === "emessa" ? "emesse" : "ricevute"}/${d.data.slice(0, 4)}/${nomeFile(v.nome)}`;
            if (chiavi.has(k)) {
              const ex = esistenti.get(k);
              if (ex && !ex.file) {
                if (salvato !== percorso) { await A.salvaFile(percorso, new Blob([v.buf])); salvato = percorso; }
                completate.push({ k, file: percorso, righe: d.righe, descrizione: d.descrizione, scadenza: d.scadenza, da_pagare: d.da_pagare, ritenuta: d.ritenuta, modalita: d.modalita || ex.modalita || "" });
              } else doppie++;
              continue;
            }
            chiavi.add(k);
            if (salvato !== percorso) { await A.salvaFile(percorso, new Blob([v.buf])); salvato = percorso; }
            nuove.push({ id: uid(), tipo, tipo_documento: d.tipo_documento, numero: d.numero, data: d.data, controparte: cp.denominazione,
              piva_controparte: cp.piva || cp.cf, descrizione: d.descrizione, righe: d.righe, imponibile: d.imponibile, iva: d.iva,
              totale: d.totale, ritenuta: d.ritenuta, da_pagare: d.da_pagare, scadenza: d.scadenza, modalita: d.modalita, pagata_manuale: false, file: percorso, generata: false });
            if (tipo === "emessa" && cp.denominazione) nuoviClienti.push({ ...cp, codice_destinatario: d.cessionario.codice_destinatario, pec: d.cessionario.pec });
          }
        } catch (e) { errori.push(`${v.nome}: ${e.message}`); }
      }
      busy("Salvataggio…");
      const nAuto = await modifica(d => {
        const mappa = new Map(d.fatture.map(f => [K(f), f]));
        for (const f of nuove) if (!mappa.has(K(f))) { d.fatture.push(f); mappa.set(K(f), f); }
        for (const c of completate) {
          const f = mappa.get(c.k);
          if (!f) continue;
          if (c.soloDati) { if (!f.modalita) f.modalita = c.modalita; }
          else if (!f.file) { const { k, soloDati, ...dati } = c; Object.assign(f, dati); }
        }
        for (const c of nuoviClienti) {
          if (!d.clienti.some(x => (c.piva && x.piva === c.piva) || (c.cf && x.cf === c.cf) || x.denominazione === c.denominazione))
            d.clienti.push({ id: uid(), ...c });
        }
        aggiornaNumero(d);
        return L.abbinaAutomatico(d);
      });
      toast(`Importate ${nuove.length} fatture nuove${completate.length ? `, ${completate.length} completate` : ""}${doppie ? `, ${doppie} già presenti` : ""}${nAuto ? `; ${nAuto} pagamenti abbinati` : ""}.`);
      if (!nuove.length && !completate.length && !doppie && !errori.length) toast("Nessuna fattura trovata nei file scelti.", true);
      errori.slice(0, 5).forEach(e => toast(e, true));
      render();
    }, "Lettura fatture…");
  }

  /** Porta "prossimo numero" oltre l'ultima fattura emessa dell'anno in corso. */
  function aggiornaNumero(d) {
    const anno = L.oggi().slice(0, 4);
    const n = f => parseInt((String(f.numero).match(/\d+/) || ["0"])[0], 10);
    const em = d.fatture.filter(f => f.tipo === "emessa" && f.data.startsWith(anno) && f.tipo_documento !== "TD04");
    if (!em.length) return;
    const ultima = em.reduce((a, f) => (n(f) > n(a) ? f : a));
    const cur = String(d.impostazioni.prossimo_numero || "1");
    if (parseInt((cur.match(/\d+/) || ["0"])[0], 10) <= n(ultima))
      d.impostazioni.prossimo_numero = String(ultima.numero).replace(/\d+/, m => String(n(ultima) + 1).padStart(m.length, "0"));
  }

  VISTE.fattura = {
    menu: "fatture",
    html(par) {
      const f = fatture().find(x => x.id === par.id);
      if (!f) return `<p>Fattura non trovata. <a href="#/fatture">Torna alle fatture</a></p>`;
      const movs = D.movimenti.filter(m => m.fattura_id === f.id);
      return `
      <p><a href="#/fatture?tipo=${f.tipo}">← Fatture ${f.tipo === "emessa" ? "emesse" : "ricevute"}</a></p>
      <h1>Fattura ${h(f.numero)} del ${dIta(f.data)} ${tag(f.stato)}</h1>
      <div class="row">
        ${f.file ? `<button class="sec" onclick="G.scaricaFattura('${f.id}')">Scarica XML</button>` : ""}
        <button class="sec" onclick="G.pagataManuale('${f.id}')">${f.pagata_manuale ? 'Togli "pagata a mano"' : "Segna pagata (contanti/altro)"}</button>
        <button class="del" onclick="G.eliminaFattura('${f.id}')">Elimina</button></div>
      ${f.generata ? `<div class="card avviso">Creata dal gestionale. Per inviarla: Aruba → Fatture → Crea/Invia → <b>Carica file XML</b>, scegli il file scaricato, controlla l'anteprima e invia.</div>` : ""}
      <div class="kpis">
        <div class="card kpi"><div class="l">${f.tipo === "emessa" ? "Cliente" : "Fornitore"}</div><div class="v s">${h(f.controparte)}</div><div class="mut">${h(f.piva_controparte)}</div></div>
        <div class="card kpi"><div class="l">Imponibile / IVA</div><div class="v s">${eur(f.imponibile)} / ${eur(f.iva)}</div><div class="mut">Totale ${eur(f.totale)}${f.ritenuta ? " · ritenuta " + eur(f.ritenuta) : ""}</div></div>
        <div class="card kpi"><div class="l">Da pagare / pagato</div><div class="v s">${eur(f.da_pagare)} / ${eur(f.pagato)}</div><div class="mut">Scadenza ${dIta(f.scadenza) || "—"}${f.modalita ? " · " + ({ MP01: "contanti", MP05: "bonifico", MP08: "carta", MP12: "RiBa", MP19: "SDD" }[f.modalita] || f.modalita) : ""}</div></div></div>
      ${(f.righe || []).length ? `<div class="card"><h2>Righe</h2><table><tr><th>Descrizione</th><th class="n">Q.tà</th><th class="n">Prezzo</th><th class="n">Totale</th><th class="n">IVA%</th></tr>
        ${f.righe.map(r => `<tr><td>${h(r.descrizione)}</td><td class="n">${h(r.quantita)}</td><td class="n">${h(r.prezzo)}</td><td class="n">${h(r.totale)}</td><td class="n">${h(r.aliquota)}</td></tr>`).join("")}</table></div>` : ""}
      <div class="card"><h2>Movimenti bancari abbinati</h2>${movs.length ? `<table>${movs.map(m => `<tr><td>${dIta(m.data)}</td><td>${h(m.descrizione)}</td><td class="n">${eur(m.importo)}</td><td><button class="sec sm" onclick="G.abbina('${m.id}','')">Scollega</button></td></tr>`).join("")}</table>` : `<p class="mut">Nessuno. Importa l'estratto conto in <a href="#/banca">Banca</a>.</p>`}</div>`;
    },
  };

  window.G = {};
  G.scaricaFattura = id => prova(async () => {
    const f = D.fatture.find(x => x.id === id);
    scaricaBlob(await A.leggiFile(f.file), f.file.split("/").pop());
  }, "Scarico il file…");
  G.pagataManuale = id => prova(async () => { await modifica(d => { const f = d.fatture.find(x => x.id === id); if (f) f.pagata_manuale = !f.pagata_manuale; }); render(); }, "Salvataggio…");
  G.eliminaFattura = id => {
    if (!confirm("Eliminare la fattura dal gestionale? Il file XML resta nella cartella OneDrive (e su Aruba).")) return;
    const f = D.fatture.find(x => x.id === id);
    prova(async () => {
      await modifica(d => { d.fatture = d.fatture.filter(x => x.id !== id); d.movimenti.forEach(m => { if (m.fattura_id === id) { m.fattura_id = null; m.categoria = ""; } }); });
      vai("#/fatture?tipo=" + (f ? f.tipo : "emessa"));
    }, "Salvataggio…");
  };

  // ---------------------------------------------------------------- nuova fattura
  VISTE.nuovafattura = {
    menu: "fatture",
    html() {
      const i = imp();
      const scad = new Date(); scad.setDate(scad.getDate() + (parseInt(i.giorni_pagamento, 10) || 30));
      const cl = [...D.clienti].sort((a, b) => a.denominazione.localeCompare(b.denominazione));
      return `
      <h1>Nuova fattura elettronica</h1>
      <p class="mut">Crea il file XML (formato FPR12) da caricare su Aruba, che lo firma e lo invia allo SdI.</p>
      <form id="ff" class="card">
        <div class="f">
          <div class="w2"><label>Cliente</label><select name="cliente" required><option value="">— scegli —</option>${cl.map(c => `<option value="${c.id}">${h(c.denominazione)}${c.piva ? " (" + h(c.piva) + ")" : ""}</option>`).join("")}</select>
            <div class="mut"><a href="#/cliente?id=nuovo&torna=nuovafattura">+ nuovo cliente</a></div></div>
          <div><label>Numero</label><input name="numero" value="${h(i.prossimo_numero)}" required></div>
          <div><label>Data</label><input type="date" name="data" value="${L.oggi()}" required></div>
          <div><label>Scadenza pagamento</label><input type="date" name="scadenza" value="${L.isoDate(scad)}"></div>
        </div>
        <h2>Righe</h2><div id="righe"></div>
        <p><button type="button" class="sec sm" onclick="G.riga()">+ riga</button></p>
        <div class="f"><div class="w2"><label>Causale (facoltativa)</label><input name="causale" maxlength="200"></div>
          <div><label class="chk"><input type="checkbox" name="bollo"> Bollo virtuale € 2 (solo operazioni senza IVA oltre € 77,47)</label></div></div>
        <div class="row between"><div id="tot" class="tot"></div><button>Crea fattura XML</button></div>
      </form>`;
    },
    dopo() { G.riga(); $("#ff").onsubmit = creaFattura; $("#ff").oninput = calcTot; },
  };
  G.riga = () => {
    const d = document.createElement("div");
    d.className = "rigaf";
    d.innerHTML = `<textarea name="r_descr" rows="1" placeholder="Descrizione" required></textarea>
      <input name="r_qta" value="1" inputmode="decimal" title="Quantità"><input name="r_prezzo" placeholder="Prezzo €" inputmode="decimal">
      <select name="r_aliq"><option>22</option><option>10</option><option>5</option><option>4</option><option value="0">0</option></select>
      <select name="r_nat"><option value="">Natura (se IVA 0)</option>${Object.entries(F.NATURE).map(([k, v]) => `<option value="${k}">${k} ${h(v)}</option>`).join("")}</select>
      <span class="rt n"></span><button type="button" class="del sm" onclick="this.parentNode.remove();">×</button>`;
    $("#righe").appendChild(d); calcTot();
  };
  function righeForm() {
    return [...document.querySelectorAll(".rigaf")].map(r => ({
      descrizione: r.querySelector("[name=r_descr]").value.trim(), quantita: r.querySelector("[name=r_qta]").value,
      prezzo: r.querySelector("[name=r_prezzo]").value, aliquota: r.querySelector("[name=r_aliq]").value, natura: r.querySelector("[name=r_nat]").value,
    })).filter(r => r.descrizione);
  }
  function calcTot() {
    const c = F.calcola(righeForm());
    document.querySelectorAll(".rigaf").forEach(r => { r.querySelector(".rt").textContent = eur(num(r.querySelector("[name=r_qta]").value) * num(r.querySelector("[name=r_prezzo]").value)); });
    $("#tot").innerHTML = `Imponibile <b>${eur(c.imponibile)}</b> · IVA <b>${eur(c.iva)}</b> · Totale <b>${eur(c.totale)}</b>`;
  }
  async function creaFattura(e) {
    e.preventDefault();
    const fd = new FormData(e.target), i = imp();
    if (!i.piva || !(i.denominazione || i.cognome)) { toast("Completa prima i tuoi dati in Impostazioni.", true); return; }
    const cli = D.clienti.find(c => c.id === fd.get("cliente"));
    const righe = righeForm();
    if (!cli || !righe.length) { toast("Scegli il cliente e inserisci almeno una riga.", true); return; }
    if (righe.some(r => num(r.aliquota) === 0 && !r.natura)) { toast("Per le righe con IVA 0 scegli la Natura.", true); return; }
    const numero = fd.get("numero").trim();
    if (D.fatture.some(f => f.tipo === "emessa" && f.numero === numero && f.data.slice(0, 4) === fd.get("data").slice(0, 4))) {
      if (!confirm(`Esiste già una fattura emessa n. ${numero} nello stesso anno. Continuare?`)) return;
    }
    await prova(async () => {
      let prog = parseInt(i.progressivo_invio, 10) || 1;
      const usati = new Set(D.fatture.map(f => (f.file || "").split("/").pop()));
      while (usati.has(F.generaXml(i, cli, { numero: "x", data: L.oggi(), righe: [] }, prog).nome)) prog++;
      const doc = { numero, data: fd.get("data"), scadenza: fd.get("scadenza"), causale: fd.get("causale"), righe, bollo: !!fd.get("bollo") };
      const g = F.generaXml(i, cli, doc, prog);
      const percorso = `fatture/emesse/${doc.data.slice(0, 4)}/${g.nome}`;
      await A.salvaFile(percorso, new Blob([g.xml], { type: "application/xml" }));
      const id = uid();
      await modifica(d => {
        d.fatture.push({ id, tipo: "emessa", tipo_documento: "TD01", numero, data: doc.data, controparte: cli.denominazione,
          piva_controparte: cli.piva || cli.cf, descrizione: righe.slice(0, 3).map(r => r.descrizione).join(" | ").slice(0, 300),
          righe: g.calcolo.righe.map(r => ({ descrizione: r.descrizione, quantita: r.q.toFixed(2), prezzo: r.p.toFixed(2), totale: r.tot.toFixed(2), aliquota: r.aliq.toFixed(2) })),
          imponibile: g.calcolo.imponibile, iva: g.calcolo.iva, totale: g.calcolo.totale, ritenuta: 0, da_pagare: g.calcolo.totale,
          scadenza: doc.scadenza, pagata_manuale: false, file: percorso, generata: true });
        d.impostazioni.progressivo_invio = String(Math.max(prog + 1, parseInt(d.impostazioni.progressivo_invio, 10) || 0));
        const m = numero.match(/^(\D*)(\d+)(.*)$/);
        if (m) d.impostazioni.prossimo_numero = m[1] + (parseInt(m[2], 10) + 1) + m[3];
      });
      scaricaBlob(new Blob([g.xml], { type: "application/xml" }), g.nome);
      toast(`Fattura creata (${g.nome}): caricala su Aruba con "Carica file XML".`);
      vai("#/fattura?id=" + id);
    }, "Creo la fattura…");
  }

  // ================================================================ CLIENTI
  VISTE.clienti = {
    html() {
      const cl = [...D.clienti].sort((a, b) => a.denominazione.localeCompare(b.denominazione));
      return `<div class="row between"><h1>Clienti</h1><a class="btn" href="#/cliente?id=nuovo">+ Nuovo cliente</a></div>
      <p class="mut">Si riempie da solo importando le fatture emesse.</p>
      <div class="lista">${cl.map(c => `<a class="riga" href="#/cliente?id=${c.id}"><div class="c1"><b>${h(c.denominazione)}</b><div class="mut">${h(c.piva || c.cf)} · ${h(c.comune)} ${c.provincia ? "(" + h(c.provincia) + ")" : ""}</div></div><div class="c2 mut">${h(c.codice_destinatario || c.pec || "")}</div></a>`).join("") || `<p class="card mut">Nessun cliente.</p>`}</div>`;
    },
  };
  const CAMPI_CLI = [["denominazione", "Denominazione / Nome e cognome", "w2"], ["paese", "Paese P.IVA", ""], ["piva", "Partita IVA", ""], ["cf", "Codice fiscale", ""],
    ["indirizzo", "Indirizzo e civico", "w2"], ["cap", "CAP", ""], ["comune", "Comune", ""], ["provincia", "Provincia (sigla)", ""], ["nazione", "Nazione", ""],
    ["codice_destinatario", "Codice destinatario SdI", ""], ["pec", "PEC", ""], ["note", "Note", "w2"]];
  VISTE.cliente = {
    menu: "clienti",
    html(par) {
      const c = D.clienti.find(x => x.id === par.id) || { paese: "IT", nazione: "IT" };
      return `<h1>${h(c.denominazione || "Nuovo cliente")}</h1>
      <form id="fc" class="card"><div class="f">${CAMPI_CLI.map(([k, l, w]) => `<div class="${w}"><label>${l}</label><input name="${k}" value="${h(c[k] || "")}" ${k === "denominazione" ? "required" : ""}></div>`).join("")}</div>
      <div class="row"><button>Salva</button><a href="#/clienti">Annulla</a>${c.id ? `<button type="button" class="del" onclick="G.eliminaCliente('${c.id}')">Elimina</button>` : ""}</div></form>`;
    },
    dopo(par) {
      $("#fc").onsubmit = e => {
        e.preventDefault();
        const v = Object.fromEntries(new FormData(e.target));
        for (const k in v) v[k] = v[k].trim();
        prova(async () => {
          await modifica(d => {
            const c = d.clienti.find(x => x.id === par.id);
            if (c) Object.assign(c, v); else d.clienti.push({ id: uid(), ...v });
          });
          vai(par.torna ? "#/" + par.torna : "#/clienti");
        }, "Salvataggio…");
      };
    },
  };
  G.eliminaCliente = id => { if (confirm("Eliminare il cliente? Le fatture restano.")) prova(async () => { await modifica(d => { d.clienti = d.clienti.filter(c => c.id !== id); }); vai("#/clienti"); }); };

  // ================================================================ BANCA
  VISTE.banca = {
    html(par) {
      const filtro = par.filtro || "da_abbinare";
      const mesi = [...new Set(D.movimenti.map(m => m.data.slice(0, 7)))].sort().reverse();
      let lista = D.movimenti.filter(m => (!par.mese || m.data.startsWith(par.mese)) && (!par.conto || (m.conto || "BCC") === par.conto) &&
        (filtro === "tutti" || (filtro === "entrate" && m.importo > 0) || (filtro === "uscite" && m.importo < 0) || (filtro === "da_abbinare" && !m.fattura_id && !m.categoria)));
      lista.sort((a, b) => (a.data < b.data ? 1 : -1));
      const tot = lista.length; lista = lista.slice(0, 300);
      const fs = fatture(), byId = Object.fromEntries(fs.map(f => [f.id, f]));
      const aperte = fs.filter(f => f.residuo > 0);
      const q = (k, v) => "#/banca?" + new URLSearchParams({ ...par, [k]: v }).toString();
      const nCarta = D.movimenti.filter(m => m.conto === "Carta").length;
      return `<h1>Banca e carta</h1>
      <div class="card"><div class="row"><label class="btn">Carica estratto conto BCC<input type="file" id="fileBanca" accept=".csv,.txt,.xls,.xlsx" hidden></label>
        <label class="btn sec">Carica movimenti carta di credito<input type="file" id="fileCarta" accept=".csv,.txt,.xls,.xlsx" multiple hidden></label></div>
        <p class="mut">Conto: home banking BCC → Movimenti → Esporta (Excel o CSV). Carta: portale della carta → Lista movimenti → scarica (anche più file insieme). Puoi ricaricare periodi sovrapposti: i doppioni vengono saltati. L'addebito mensile della carta sul conto viene segnato come "Addebito carta", così le spese non contano due volte.</p></div>
      <div class="row between filtri"><div class="row">
        <select onchange="location.hash=this.value">${[["da_abbinare", "Da abbinare / classificare"], ["tutti", "Tutti"], ["entrate", "Entrate"], ["uscite", "Uscite"]].map(([k, v]) => `<option value="${q("filtro", k)}" ${sel(k, filtro)}>${v}</option>`).join("")}</select>
        <select onchange="location.hash=this.value"><option value="${q("mese", "")}">Tutti i mesi</option>${mesi.map(m => `<option value="${q("mese", m)}" ${sel(m, par.mese)}>${m}</option>`).join("")}</select>
        ${nCarta ? `<select onchange="location.hash=this.value">${[["", "Conto e carta"], ["BCC", "Solo conto BCC"], ["Carta", "Solo carta"]].map(([k, v]) => `<option value="${q("conto", k)}" ${sel(k, par.conto || "")}>${v}</option>`).join("")}</select>` : ""}</div>
        <button class="sec" onclick="G.autoAbbina()">Abbina automaticamente</button></div>
      <div class="lista">${lista.map(m => {
        const f = m.fattura_id && byId[m.fattura_id];
        const tipo = m.importo > 0 ? "emessa" : "ricevuta";
        const cand = f ? [] : L.candidati(m, fs).slice(0, 5);
        const altre = aperte.filter(x => x.tipo === tipo);
        return `<div class="riga mov">
          <div class="c1"><div class="mut">${dIta(m.data)}${m.conto === "Carta" ? ' · <span class="tag">carta</span>' : ""}</div>${h(m.descrizione)}</div>
          <div class="c2"><b class="${m.importo > 0 ? "pos" : ""}">${eur(m.importo)}</b></div>
          <div class="c3">${f ? `<a href="#/fattura?id=${f.id}">Fatt. ${h(f.numero)} · ${h(f.controparte)}</a> <button class="sec sm" onclick="G.abbina('${m.id}','')">×</button>` :
            `<select onchange="G.abbina('${m.id}',this.value)"><option value="">Abbina a fattura…</option>${cand.length ? `<optgroup label="Suggerite">${cand.map(c => `<option value="${c.f.id}">${h(c.f.numero)} ${h(c.f.controparte.slice(0, 25))} ${eur(c.f.residuo)}</option>`).join("")}</optgroup>` : ""}<optgroup label="Tutte le aperte">${altre.map(x => `<option value="${x.id}">${h(x.numero)} ${h(x.controparte.slice(0, 25))} ${eur(x.residuo)}</option>`).join("")}</optgroup></select>`}
            <select onchange="G.categoria('${m.id}',this.value)">${L.CATEGORIE_MOV.map(c => `<option ${sel(c, m.categoria || "")}>${c}</option>`).join("")}</select></div></div>`;
      }).join("") || `<p class="card mut">${filtro === "da_abbinare" ? "Tutto abbinato o classificato." : "Nessun movimento."}</p>`}</div>
      ${tot > 300 ? `<p class="mut">Mostrati 300 di ${tot}: filtra per mese.</p>` : ""}
      <p class="row">${par.mese ? `<button class="del sm" onclick="G.eliminaMese('${par.mese}')">Elimina i movimenti di ${par.mese}</button>` : ""}
        ${D.movimenti.length ? `<button class="del sm" onclick="G.eliminaTuttiMov()">Elimina tutti i movimenti (${D.movimenti.length})</button>` : ""}</p>`;
    },
    dopo() {
      $("#fileBanca").onchange = e => leggiBanca(e.target.files[0], "BCC");
      $("#fileCarta").onchange = e => leggiCarta([...e.target.files]);
    },
  };

  function celle(v) {
    if (v == null) return "";
    if (v instanceof Date) { const d = new Date(v.getTime() + 12 * 3600 * 1000); return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`; }
    if (typeof v === "number") return v.toFixed(2).replace(".", ",");
    return String(v).trim();
  }
  async function leggiRighe(file) {
      const buf = await leggiFileInput(file);
      let rows;
      const u8 = new Uint8Array(buf);
      const testa = new TextDecoder("latin1").decode(u8.slice(0, 2000)).toLowerCase();
      if (/\.(csv|txt)$/i.test(file.name) && !testa.includes("<table")) {
        let txt; try { txt = new TextDecoder("utf-8", { fatal: true }).decode(u8); } catch (e) { txt = new TextDecoder("windows-1252").decode(u8); }
        rows = L.parseCsv(txt.replace(/^\uFEFF/, ""));
      } else {
        const wb = XLSX.read(u8, { type: "array", cellDates: true, raw: true }); // raw: testo così com'è (formati italiani)
        rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: "" }).map(r => r.map(celle));
      }
      return rows;
  }
  async function leggiBanca(file, conto) {
    if (!file) return;
    await prova(async () => {
      const rows = await leggiRighe(file);
      if (!rows.length) throw new Error("file vuoto");
      const hI = L.trovaIntestazione(rows);
      let mappa = L.proponiMappa(rows[hI] || []);
      const salvata = imp().mappa_banca;
      if (mappa.data < 0 && salvata) mappa = salvata;
      IMPORT = { rows, h: hI, mappa, nome: file.name, conto: L.eCarta(rows[hI] || []) ? "Carta" : conto };
      vai("#/mappa");
    }, "Leggo il file…");
  }

  async function leggiCarta(files) {
    if (!files.length) return;
    await prova(async () => {
      const movs = [];
      for (const f of files) {
        const rows = await leggiRighe(f);
        const hI = L.trovaIntestazione(rows);
        if (!L.eCarta(rows[hI] || [])) {
          if (files.length === 1) { IMPORT = { rows, h: hI, mappa: L.proponiMappa(rows[hI] || []), nome: f.name, conto: "Carta" }; vai("#/mappa"); return; }
          throw new Error(`${f.name}: formato non riconosciuto, caricalo da solo per scegliere le colonne`);
        }
        movs.push(...L.converti(rows, hI, L.proponiMappa(rows[hI])));
      }
      await importaMovimenti(movs, "Carta", null);
    }, "Leggo i movimenti della carta…");
  }

  async function importaMovimenti(movs, conto, mappa) {
    const r = await modifica(d => {
      const visti = new Set(d.movimenti.map(m => m.hash));
      let n = 0;
      for (const m of movs) {
        const hash = conto === "Carta" ? "C:" + m.hash : m.hash;
        if (visti.has(hash)) continue;
        visti.add(hash);
        d.movimenti.push({ id: uid(), ...m, hash, conto, fattura_id: null, categoria: L.categoriaAuto(m.descrizione, m.importo), note: "" });
        n++;
      }
      for (const m of d.movimenti) if (!m.fattura_id && !m.categoria && (m.conto || "BCC") === "BCC") { const c = L.categoriaAuto(m.descrizione, m.importo); if (c === "Addebito carta") m.categoria = c; }
      if (mappa && conto === "BCC") d.impostazioni.mappa_banca = mappa;
      return { n, auto: L.abbinaAutomatico(d) };
    });
    toast(`Importati ${r.n} movimenti nuovi (${conto === "Carta" ? "carta" : "conto"}) su ${movs.length}; ${r.auto} abbinati in automatico alle fatture.`);
    vai("#/banca" + (conto === "Carta" ? "?filtro=tutti&conto=Carta" : ""));
  }

  VISTE.mappa = {
    menu: "banca",
    html() {
      if (!IMPORT) return `<p>Nessun file in lettura. <a href="#/banca">Torna a Banca</a></p>`;
      const { rows, h: hI, mappa } = IMPORT;
      const header = rows[hI] || [];
      const ncol = Math.max(...rows.slice(0, 80).map(r => r.length));
      const ante = L.converti(rows, hI, mappa).slice(0, 12);
      const tot = L.converti(rows, hI, mappa).length;
      const opz = c => `<option value="-1">— nessuna —</option>` + Array.from({ length: ncol }, (_, i) => `<option value="${i}" ${sel(i, mappa[c])}>${i + 1}: ${h(String(header[i] || "").slice(0, 30))}</option>`).join("");
      return `<h1>Controlla le colonne</h1>
      <p class="mut">${h(IMPORT.nome)}: ${rows.length} righe. Verifica le colonne (la scelta viene ricordata), poi importa.</p>
      <p>Conto: <select id="mConto"><option ${sel("BCC", IMPORT.conto)}>BCC</option><option ${sel("Carta", IMPORT.conto)}>Carta</option></select></p>
      <div class="card"><div class="f">
        <div class="w2"><label>Riga di intestazione</label><select id="mH">${rows.slice(0, 60).map((r, i) => `<option value="${i}" ${sel(i, hI)}>${i + 1}: ${h(r.slice(0, 3).join(" | ").slice(0, 50))}</option>`).join("")}</select></div>
        ${[["data", "Data operazione"], ["valuta", "Data valuta"], ["descrizione", "Descrizione / causale"], ["importo", "Importo (con segno)"], ["dare", "oppure Dare / Uscite"], ["avere", "e Avere / Entrate"]].map(([k, l]) => `<div><label>${l}</label><select data-c="${k}">${opz(k)}</select></div>`).join("")}
      </div><p class="mut">Usa "Importo" se c'è una sola colonna con + e −; altrimenti lascia Importo vuoto e indica Dare e Avere.</p>
      <div class="row"><button onclick="G.importaBanca()" ${tot ? "" : "disabled"}>Importa ${tot} movimenti</button><a href="#/banca">Annulla</a></div></div>
      <h2>Anteprima</h2><div class="card"><table>${ante.map(m => `<tr><td>${dIta(m.data)}</td><td>${h(m.descrizione)}</td><td class="n">${eur(m.importo)}</td></tr>`).join("") || `<tr><td class="err">Nessun movimento riconosciuto: correggi le colonne.</td></tr>`}</table></div>`;
    },
    dopo() {
      $("#mConto").onchange = e => { IMPORT.conto = e.target.value; };
      $("#mH").onchange = e => { IMPORT.h = +e.target.value; IMPORT.mappa = L.proponiMappa(IMPORT.rows[IMPORT.h] || []); render(); };
      document.querySelectorAll("[data-c]").forEach(s => { s.onchange = () => { IMPORT.mappa[s.dataset.c] = +s.value; render(); }; });
    },
  };
  G.importaBanca = () => prova(async () => {
    const movs = L.converti(IMPORT.rows, IMPORT.h, IMPORT.mappa);
    const { conto, mappa } = IMPORT;
    IMPORT = null;
    await importaMovimenti(movs, conto || "BCC", { ...mappa });
  }, "Importazione…");
  G.abbina = (mid, fid) => prova(async () => {
    await modifica(d => { const m = d.movimenti.find(x => x.id === mid); if (m) { m.fattura_id = fid || null; m.categoria = fid ? (m.importo > 0 ? "Incasso fattura" : "Pagamento fornitore") : ""; } });
    render();
  }, "Salvataggio…");
  G.categoria = (mid, c) => prova(async () => { await modifica(d => { const m = d.movimenti.find(x => x.id === mid); if (m) m.categoria = c; }); render(); }, "Salvataggio…");
  G.autoAbbina = () => prova(async () => { const n = await modifica(d => L.abbinaAutomatico(d)); toast(`Abbinati ${n} movimenti.`); render(); }, "Abbinamento…");
  G.eliminaTuttiMov = () => { if (confirm(`Eliminare tutti i ${D.movimenti.length} movimenti bancari? Le fatture restano; dopo ricarichi l'estratto conto.`)) prova(async () => { await modifica(d => { d.movimenti = []; }); vai("#/banca?filtro=tutti"); }, "Salvataggio…"); };
  G.eliminaMese = mese => { if (confirm(`Eliminare tutti i movimenti di ${mese}?`)) prova(async () => { await modifica(d => { d.movimenti = d.movimenti.filter(m => !m.data.startsWith(mese)); }); vai("#/banca?filtro=tutti"); }); };

  // ================================================================ SPESE
  const inizioMese = () => L.oggi().slice(0, 8) + "01";
  function speseFiltrate(par) {
    const da = par.da || inizioMese(), a = par.a || L.oggi();
    return { da, a, lista: D.spese.filter(s => s.data >= da && s.data <= a && (!par.cliente || s.cliente === par.cliente)).sort((x, y) => (x.data < y.data ? -1 : 1)) };
  }
  VISTE.spese = {
    html(par) {
      const { da, a, lista } = speseFiltrate(par);
      const perCat = {};
      lista.forEach(s => { perCat[s.categoria || "Altro"] = (perCat[s.categoria || "Altro"] || 0) + s.importo; });
      const clienti = [...new Set(D.spese.map(s => s.cliente).filter(Boolean))].sort();
      const qs = new URLSearchParams({ da, a, cliente: par.cliente || "" }).toString();
      return `<div class="row between"><h1>Note spese</h1><a class="btn" href="#/spesa?id=nuova">+ Nuova spesa</a></div>
      <form class="card row filtri" onsubmit="event.preventDefault();location.hash='#/spese?'+new URLSearchParams(new FormData(this))">
        <div><label>Dal</label><input type="date" name="da" value="${da}"></div><div><label>Al</label><input type="date" name="a" value="${a}"></div>
        <div><label>Cliente</label><select name="cliente"><option value="">Tutti</option>${clienti.map(c => `<option ${sel(c, par.cliente)}>${h(c)}</option>`).join("")}</select></div>
        <button class="sec">Filtra</button><a class="btn sec" href="#/stampa?${qs}">Stampa nota spese</a></form>
      <div class="kpis">${Object.entries(perCat).map(([k, v]) => `<div class="card kpi"><div class="l">${h(k)}</div><div class="v s">${eur(v)}</div></div>`).join("")}<div class="card kpi"><div class="l">Totale</div><div class="v s">${eur(sum(lista, "importo"))}</div></div></div>
      <div class="lista">${lista.map(s => `<a class="riga" href="#/spesa?id=${s.id}"><div class="c1"><b>${h(s.categoria)}</b> ${s.ricevuta ? "📎" : ""}<div class="mut">${dIta(s.data)} · ${h(s.cliente || "")}${s.trasferta ? " · " + h(s.trasferta) : ""}</div><div class="mut descr">${h(s.descrizione || "")}${s.esercente ? " – " + h(s.esercente) : ""}${s.km ? ` (${s.km} km × ${s.tariffa_km} €)` : ""}</div></div><div class="c2"><b>${eur(s.importo)}</b></div></a>`).join("") || `<p class="card mut">Nessuna spesa nel periodo.</p>`}</div>`;
    },
  };
  VISTE.spesa = {
    menu: "spese",
    html(par) {
      const s = D.spese.find(x => x.id === par.id) || { data: L.oggi(), categoria: "Vitto", importo: 0, km: "", tariffa_km: imp().tariffa_km, cliente: par.cliente || "", trasferta: par.trasferta || "" };
      const clienti = [...new Set([...D.clienti.map(c => c.denominazione), ...D.spese.map(x => x.cliente)].filter(Boolean))].sort();
      const trasf = [...new Set(D.spese.map(x => x.trasferta).filter(Boolean))].slice(-30);
      return `<p><a href="#/spese">← Note spese</a></p><h1>${s.id ? "Modifica spesa" : "Nuova spesa"}</h1>
      <form id="fs" class="card"><div class="f">
        <div class="w2"><label>Ricevuta (foto o PDF)</label>
          <label class="drop"><input type="file" id="foto" accept="image/*,application/pdf" hidden><span id="fotoTxt">📷 ${s.ricevuta ? "Sostituisci la ricevuta" : "Scatta o scegli la foto della ricevuta"}</span></label>
          <div id="anteprima">${s.ricevuta ? `<button type="button" class="sec sm" onclick="G.apriRicevuta('${s.id}')">Apri ricevuta allegata</button>` : ""}</div></div>
        <div><label>Data</label><input type="date" name="data" value="${h(s.data)}" required></div>
        <div><label>Categoria</label><select name="categoria" id="cat">${L.CATEGORIE_SPESE.map(c => `<option ${sel(c, s.categoria)}>${c}</option>`).join("")}</select></div>
        <div><label>Importo €</label><input name="importo" id="importo" value="${num(s.importo) ? num(s.importo).toFixed(2) : ""}" placeholder="0,00" inputmode="decimal" required></div>
        <div class="km"><label>Km percorsi</label><input name="km" id="km" value="${h(s.km || "")}" inputmode="decimal"></div>
        <div class="km"><label>€ / km</label><input name="tariffa_km" id="tar" value="${h(s.tariffa_km || imp().tariffa_km)}" inputmode="decimal"></div>
        <div><label>Cliente</label><input name="cliente" list="dl_cl" value="${h(s.cliente || "")}"><datalist id="dl_cl">${clienti.map(c => `<option>${h(c)}</option>`).join("")}</datalist></div>
        <div><label>Trasferta / commessa</label><input name="trasferta" list="dl_tr" value="${h(s.trasferta || "")}"><datalist id="dl_tr">${trasf.map(c => `<option>${h(c)}</option>`).join("")}</datalist></div>
        <div><label>Pagamento</label><select name="pagamento">${["", "carta", "bancomat", "contanti", "bonifico"].map(p => `<option ${sel(p, s.pagamento || "")}>${p}</option>`).join("")}</select></div>
        <div class="w2"><label>Descrizione</label><input name="descrizione" value="${h(s.descrizione || "")}"></div>
        <div><label>Esercente</label><input name="esercente" value="${h(s.esercente || "")}"></div>
        <div><label>P.IVA esercente</label><input name="piva_esercente" value="${h(s.piva_esercente || "")}"></div>
        <div class="w2"><label>Note</label><input name="note" value="${h(s.note || "")}"></div>
        <div class="w2"><label class="chk"><input type="checkbox" name="rimborsabile" ${s.rimborsabile ? "checked" : ""}> Da rifatturare / rimborsare al cliente</label></div>
      </div>
      <div class="row"><button>Salva</button><button type="button" class="sec" id="altra">Salva e aggiungi un'altra</button>${s.id ? `<button type="button" class="del" onclick="G.eliminaSpesa('${s.id}')">Elimina</button>` : ""}</div></form>`;
    },
    dopo(par) {
      const km = () => {
        const isKm = $("#cat").value === "Rimborso km";
        document.querySelectorAll(".km").forEach(e => { e.style.display = isKm ? "" : "none"; });
        $("#importo").readOnly = isKm;
        if (isKm) $("#importo").value = (num($("#km").value) * num($("#tar").value)).toFixed(2);
      };
      $("#cat").onchange = km; $("#km").oninput = km; $("#tar").oninput = km; km();
      $("#foto").onchange = e => {
        const f = e.target.files[0];
        if (!f) return;
        $("#fotoTxt").textContent = "📎 " + f.name;
        $("#anteprima").innerHTML = f.type.startsWith("image/") ? `<img class="thumb" src="${URL.createObjectURL(f)}">` : "";
      };
      const salva = altra => prova(async () => {
        const fd = new FormData($("#fs"));
        const v = Object.fromEntries(fd);
        for (const k in v) if (typeof v[k] === "string") v[k] = v[k].trim();
        v.km = num(v.km); v.tariffa_km = num(v.tariffa_km);
        v.importo = v.categoria === "Rimborso km" ? L.r2(v.km * v.tariffa_km) : L.r2(num(v.importo));
        v.rimborsabile = !!fd.get("rimborsabile");
        if (!v.data) throw new Error("La data è obbligatoria");
        const id = par.id && par.id !== "nuova" ? par.id : uid();
        const f = $("#foto").files[0];
        if (f) {
          busy("Carico la ricevuta su OneDrive…");
          const blob = await comprimiImmagine(f);
          const ext = blob.type === "image/jpeg" ? "jpg" : (f.name.split(".").pop() || "jpg").toLowerCase();
          v.ricevuta = `ricevute/${v.data.slice(0, 4)}/${v.data}_${nomeFile(v.categoria)}_${v.importo.toFixed(2)}_${id}.${ext}`;
          await A.salvaFile(v.ricevuta, blob);
        }
        busy("Salvataggio…");
        await modifica(d => {
          const s = d.spese.find(x => x.id === id);
          if (s) { if (!v.ricevuta) delete v.ricevuta; Object.assign(s, v); } else d.spese.push({ id, ricevuta: "", ...v });
        });
        toast("Spesa salvata.");
        if (altra) { vai(`#/spesa?id=nuova&cliente=${encodeURIComponent(v.cliente)}&trasferta=${encodeURIComponent(v.trasferta)}&t=${Date.now()}`); }
        else vai("#/spese?" + new URLSearchParams({ da: v.data < inizioMese() ? v.data : inizioMese(), a: L.oggi() }));
      }, "Salvataggio…");
      $("#fs").onsubmit = e => { e.preventDefault(); salva(false); };
      $("#altra").onclick = () => { if ($("#fs").reportValidity()) salva(true); };
    },
  };
  G.apriRicevuta = id => prova(async () => {
    const s = D.spese.find(x => x.id === id);
    const blob = await A.leggiFile(s.ricevuta);
    const url = URL.createObjectURL(blob);
    $("#anteprima").innerHTML = blob.type.startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(s.ricevuta)
      ? `<img class="thumb" src="${url}">` : `<a class="btn sec sm" href="${url}" target="_blank">Apri PDF</a>`;
  }, "Apro la ricevuta…");
  G.eliminaSpesa = id => {
    if (!confirm("Eliminare la spesa? La foto della ricevuta resta nella cartella OneDrive.")) return;
    prova(async () => { await modifica(d => { d.spese = d.spese.filter(s => s.id !== id); }); vai("#/spese"); });
  };

  VISTE.stampa = {
    menu: "spese",
    html(par) {
      const { da, a, lista } = speseFiltrate(par);
      const i = imp();
      return `<p class="noprint"><a href="#/spese?${new URLSearchParams(par)}">← Note spese</a> <button onclick="print()">Stampa / Salva PDF</button></p>
      <h1>Nota spese</h1>
      <p><b>${h(i.denominazione || (i.nome + " " + i.cognome))}</b> · P.IVA ${h(i.piva)}<br>${h(i.indirizzo)} ${h(i.cap)} ${h(i.comune)}</p>
      <p>Periodo dal ${dIta(da)} al ${dIta(a)}${par.cliente ? ` · Cliente: <b>${h(par.cliente)}</b>` : ""}</p>
      <table class="stampa-t"><tr><th>Data</th><th>Trasferta</th><th>Categoria</th><th>Descrizione</th><th class="n">Km</th><th class="n">Importo</th><th>Ric.</th></tr>
      ${lista.map(s => `<tr><td>${dIta(s.data)}</td><td>${h(s.trasferta || "")}${!par.cliente && s.cliente ? " (" + h(s.cliente) + ")" : ""}</td><td>${h(s.categoria)}</td><td>${h(s.descrizione || "")}${s.esercente ? " – " + h(s.esercente) : ""}${s.km ? ` (${s.tariffa_km} €/km)` : ""}</td><td class="n">${s.km || ""}</td><td class="n">${eur(s.importo)}</td><td>${s.ricevuta ? "✓" : ""}</td></tr>`).join("")}
      <tr><th colspan="4">Totale</th><th class="n">${sum(lista, "km") || ""}</th><th class="n">${eur(sum(lista, "importo"))}</th><th></th></tr></table>
      <div class="firma"><div>Data</div><div>Firma</div></div>`;
    },
  };

  // ================================================================ COMMERCIALISTA
  function periodo(da, a) {
    const fs = fatture().filter(f => f.data >= da && f.data <= a);
    return {
      em: fs.filter(f => f.tipo === "emessa").sort((x, y) => (x.data < y.data ? -1 : 1)),
      ric: fs.filter(f => f.tipo === "ricevuta").sort((x, y) => (x.data < y.data ? -1 : 1)),
      mov: D.movimenti.filter(m => m.data >= da && m.data <= a).sort((x, y) => (x.data < y.data ? -1 : 1)),
      sp: D.spese.filter(s => s.data >= da && s.data <= a).sort((x, y) => (x.data < y.data ? -1 : 1)),
    };
  }
  VISTE.commercialista = {
    html(par) {
      const now = new Date(), qn = Math.floor(now.getMonth() / 3);
      const da = par.da || L.isoDate(new Date(now.getFullYear(), qn * 3, 1)), a = par.a || L.oggi();
      const trim = [];
      for (const y of [now.getFullYear(), now.getFullYear() - 1]) for (let t = 0; t < 4; t++) trim.push([`${t + 1}° trim. ${y}`, L.isoDate(new Date(y, t * 3, 1)), L.isoDate(new Date(y, t * 3 + 3, 0))]);
      const p = periodo(da, a);
      const riep = L.riepilogoMesi(p.em, p.ric, p.mov, p.sp);
      const K = ["vendite", "iva_debito", "acquisti", "iva_credito", "saldo_iva", "entrate", "uscite", "note_spese"];
      return `<h1>Per il commercialista</h1>
      <form class="card row filtri" onsubmit="event.preventDefault();location.hash='#/commercialista?'+new URLSearchParams(new FormData(this))">
        <div><label>Dal</label><input type="date" name="da" value="${da}"></div><div><label>Al</label><input type="date" name="a" value="${a}"></div><button class="sec">Aggiorna</button>
        <div class="mut w100">Rapido: ${trim.map(([t, d1, d2]) => `<a href="#/commercialista?da=${d1}&a=${d2}">${t}</a>`).join(" · ")}</div></form>
      <div class="kpis">
        <div class="card kpi"><div class="l">Fatture emesse</div><div class="v">${p.em.length}</div><div class="mut">${eur(sum(p.em, "imponibile"))}</div></div>
        <div class="card kpi"><div class="l">Fatture ricevute</div><div class="v">${p.ric.length}</div><div class="mut">${eur(sum(p.ric, "imponibile"))}</div></div>
        <div class="card kpi"><div class="l">Movimenti banca</div><div class="v">${p.mov.length}</div><div class="mut">${p.mov.filter(m => !m.fattura_id && !m.categoria).length} non classificati</div></div>
        <div class="card kpi"><div class="l">Note spese</div><div class="v">${p.sp.length}</div><div class="mut">${eur(sum(p.sp, "importo"))}</div></div></div>
      <div class="card"><div class="row">
        <button onclick="G.esporta('${da}','${a}','zip')">⬇ Scarica pacchetto ZIP</button>
        <button class="sec" onclick="G.esporta('${da}','${a}','onedrive')">Salva ZIP su OneDrive</button>
        <button class="sec" onclick="G.esporta('${da}','${a}','xlsx')">Solo Excel</button>
        <a class="btn sec" href="#/stampa?da=${da}&a=${a}">Nota spese stampabile</a></div>
        <p class="mut">Lo ZIP contiene l'Excel di riepilogo (fatture, banca, note spese, IVA per mese), gli XML delle fatture e le ricevute. "Salva su OneDrive" lo mette nella cartella <b>export</b>: da lì puoi condividerlo con il commercialista.</p><div id="esito"></div></div>
      <h2>Riepilogo per mese</h2>
      <div class="card scroll"><table><tr><th>Mese</th><th class="n">Vendite</th><th class="n">IVA debito</th><th class="n">Acquisti</th><th class="n">IVA credito</th><th class="n">Saldo IVA</th><th class="n">Entrate</th><th class="n">Uscite</th><th class="n">Note spese</th></tr>
      ${riep.map(([m, d]) => `<tr><td>${m}</td>${K.map(k => `<td class="n">${eur(d[k])}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="9" class="mut">Nessun dato nel periodo.</td></tr>`}</table></div>
      <p class="mut">Il saldo IVA è indicativo (non considera acconti, crediti precedenti, IVA indetraibile): la liquidazione la fa il commercialista.</p>`;
    },
  };

  function creaExcel(da, a) {
    const p = periodo(da, a), i = imp();
    const wb = XLSX.utils.book_new();
    const EUR = '#,##0.00 "€";-#,##0.00 "€"';
    const dt = s => { if (!s) return null; const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d, 12); };
    function foglio(nome, intest, righe, money, larg, totale = true) {
      const aoa = [intest, ...righe];
      const ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true });
      const n = righe.length + 1;
      for (let r = 1; r < n; r++) for (let c = 0; c < intest.length; c++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        if (!cell) continue;
        if (cell.t === "d") cell.z = "dd/mm/yyyy";
        if (money.includes(c) && cell.t === "n") cell.z = EUR;
      }
      if (totale && righe.length && money.length) {
        const r = n + 1;
        ws[XLSX.utils.encode_cell({ r, c: 0 })] = { t: "s", v: "TOTALE" };
        for (const c of money) {
          const L_ = XLSX.utils.encode_col(c);
          ws[XLSX.utils.encode_cell({ r, c })] = { t: "n", f: `SUM(${L_}2:${L_}${n})`, z: EUR };
        }
        ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r, c: intest.length - 1 } });
      }
      ws["!cols"] = larg.map(w => ({ wch: w }));
      XLSX.utils.book_append_sheet(wb, ws, nome);
    }
    const riep = L.riepilogoMesi(p.em, p.ric, p.mov, p.sp);
    const K = ["vendite", "iva_debito", "acquisti", "iva_credito", "saldo_iva", "entrate", "uscite", "note_spese"];
    foglio("Riepilogo", ["Mese", "Vendite (imponibile)", "IVA a debito", "Acquisti (imponibile)", "IVA a credito", "Saldo IVA", "Entrate banca", "Uscite banca", "Note spese"],
      riep.map(([m, d]) => [m, ...K.map(k => d[k])]), [1, 2, 3, 4, 5, 6, 7, 8], [10, 20, 14, 20, 14, 14, 15, 15, 14]);
    const wsR = wb.Sheets.Riepilogo;
    XLSX.utils.sheet_add_aoa(wsR, [[`${i.denominazione || (i.nome + " " + i.cognome)} - P.IVA ${i.piva} - periodo ${dIta(da)} - ${dIta(a)}`]], { origin: { r: riep.length + 4, c: 0 } });
    for (const [nome, lista, cp] of [["Fatture emesse", p.em, "Cliente"], ["Fatture ricevute", p.ric, "Fornitore"]]) {
      foglio(nome, ["Data", "Numero", "Tipo", cp, "P.IVA/CF", "Imponibile", "IVA", "Totale", "Ritenuta", "Scadenza", "Stato", "Pagato", "Descrizione", "File"],
        lista.map(f => [dt(f.data), f.numero, f.tipo_documento, f.controparte, f.piva_controparte, f.imponibile, f.iva, f.totale, f.ritenuta, dt(f.scadenza), f.stato, f.pagato, f.descrizione, (f.file || "").split("/").pop()]),
        [5, 6, 7, 8, 11], [11, 12, 7, 32, 15, 13, 12, 13, 11, 11, 11, 12, 50, 30]);
    }
    const byId = Object.fromEntries(D.fatture.map(f => [f.id, f]));
    foglio("Banca e carta", ["Data", "Valuta", "Conto", "Descrizione", "Importo", "Categoria", "Fattura abbinata", "Note"],
      p.mov.map(m => [dt(m.data), dt(m.valuta), m.conto || "BCC", m.descrizione, m.importo, m.categoria, byId[m.fattura_id] ? `${byId[m.fattura_id].numero} - ${byId[m.fattura_id].controparte}` : "", m.note || ""]),
      [4], [11, 11, 8, 70, 13, 20, 35, 30]);
    foglio("Note spese", ["Data", "Cliente", "Trasferta", "Categoria", "Descrizione", "Esercente", "P.IVA esercente", "Km", "€/km", "Importo", "Pagamento", "Rimborsabile", "Ricevuta"],
      p.sp.map(s => [dt(s.data), s.cliente, s.trasferta, s.categoria, s.descrizione, s.esercente, s.piva_esercente, s.km || null, s.km ? s.tariffa_km : null, s.importo, s.pagamento, s.rimborsabile ? "sì" : "", (s.ricevuta || "").split("/").pop()]),
      [9], [11, 25, 20, 18, 35, 25, 14, 8, 7, 12, 12, 11, 40]);
    return { blob: new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx", cellDates: true })], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), p };
  }

  G.esporta = (da, a, modo) => prova(async () => {
    const { blob: xl, p } = creaExcel(da, a);
    const base = `commercialista_${da}_${a}`;
    if (modo === "xlsx") { scaricaBlob(xl, base + ".xlsx"); return; }
    const z = new JSZip();
    z.file(base + ".xlsx", xl);
    const file = [...p.em.map(f => ["fatture_emesse", f.file]), ...p.ric.map(f => ["fatture_ricevute", f.file]), ...p.sp.map(s => ["ricevute_spese", s.ricevuta])].filter(x => x[1]);
    const mancanti = [];
    let n = 0;
    for (const [cart, perc] of file) {
      busy(`Raccolgo i file ${++n} di ${file.length}…`);
      try { z.file(`${cart}/${perc.split("/").pop()}`, await A.leggiFile(perc)); } catch (e) { mancanti.push(perc); }
    }
    busy("Creo lo ZIP…");
    const zip = await z.generateAsync({ type: "blob" });
    if (modo === "onedrive") {
      busy("Salvo su OneDrive…");
      await A.salvaFile(`export/${base}.zip`, zip);
      let link = "";
      try { link = await A.linkFile(`export/${base}.zip`); } catch (e) { /* */ }
      $("#esito").innerHTML = `<p class="ok">Salvato in OneDrive › ${h(A.cartella || "Gestionale")} › export › ${base}.zip ${link && !A.prova ? `· <a href="${h(link)}" target="_blank">apri in OneDrive</a> (da lì: Condividi)` : ""}</p>`;
    } else scaricaBlob(zip, base + ".zip");
    if (mancanti.length) toast(`${mancanti.length} file non trovati su OneDrive (spostati o eliminati?).`, true);
  }, "Preparo l'export…");

  // ================================================================ IMPOSTAZIONI
  const CAMPI_IMP = [["nome", "Nome", ""], ["cognome", "Cognome", ""], ["denominazione", "Denominazione ditta (se vuota usa nome e cognome)", "w2"],
    ["piva", "Partita IVA", ""], ["cf", "Codice fiscale", ""], ["indirizzo", "Indirizzo e civico", "w2"], ["cap", "CAP", ""], ["comune", "Comune", ""],
    ["provincia", "Provincia (sigla)", ""], ["iban", "IBAN (stampato in fattura)", "w2"]];
  VISTE.impostazioni = {
    html() {
      const i = imp();
      return `<h1>Impostazioni</h1>
      <form id="fi">
      <div class="card"><h2>I tuoi dati</h2><div class="f">${CAMPI_IMP.map(([k, l, w]) => `<div class="${w}"><label>${l}</label><input name="${k}" value="${h(i[k] || "")}"></div>`).join("")}
        <div><label>Regime fiscale</label><select name="regime"><option value="RF01" ${sel("RF01", i.regime)}>RF01 Ordinario / semplificato</option><option value="RF19" ${sel("RF19", i.regime)}>RF19 Forfettario</option></select></div></div></div>
      <div class="card"><h2>Fatture e note spese</h2><div class="f">
        <div><label>Prossimo numero fattura</label><input name="prossimo_numero" value="${h(i.prossimo_numero)}"></div>
        <div><label>Progressivo invio (nome file XML)</label><input name="progressivo_invio" value="${h(i.progressivo_invio)}"></div>
        <div><label>Giorni pagamento predefiniti</label><input name="giorni_pagamento" value="${h(i.giorni_pagamento)}"></div>
        <div><label>Rimborso km €/km (tabelle ACI)</label><input name="tariffa_km" value="${h(i.tariffa_km)}" inputmode="decimal"></div>
        <div><label>Considera pagate tutte le fatture fino all'anno</label><input name="pagate_fino" value="${h(i.pagate_fino || "")}" inputmode="numeric" placeholder="es. 2025 (vuoto = nessuno)"></div></div></div>
      <button>Salva impostazioni</button></form>
      <div class="card"><h2>Account e dati</h2>
        <p>Collegato come <b>${h(A.utente)}</b>. ${A.prova ? "I dati di prova restano solo in questo browser." : `I dati sono nella cartella OneDrive <b>${h(A.cartella)}</b>: <code>dati.json</code>, le fatture, le ricevute, gli export e una copia di sicurezza giornaliera in <code>backup</code>.`}</p>
        <div class="row"><button class="sec" onclick="G.esci()">${A.prova ? "Esci dalla prova" : "Esci"}</button>
        <button class="sec" onclick="G.backupScarica()">Scarica copia dei dati (JSON)</button></div></div>`;
    },
    dopo() {
      $("#fi").onsubmit = e => {
        e.preventDefault();
        const v = Object.fromEntries(new FormData(e.target));
        for (const k in v) v[k] = v[k].trim();
        v.provincia = v.provincia.toUpperCase();
        prova(async () => { await modifica(d => { Object.assign(d.impostazioni, v); }); toast("Impostazioni salvate."); render(); }, "Salvataggio…");
      };
    },
  };
  G.esci = () => { if (confirm("Uscire?")) A.esci(); };
  G.backupScarica = () => scaricaBlob(new Blob([JSON.stringify(D, null, 1)], { type: "application/json" }), `gestionale_${L.oggi()}.json`);

  // ================================================================ AVVIO
  function schermata(html) { $("#app").hidden = true; const s = $("#schermata"); s.hidden = false; s.innerHTML = html; }

  async function avvia() {
    const cfg = { ...(window.GESTIONALE_CONFIG || {}) };
    try { Object.assign(cfg, JSON.parse(localStorage.getItem("gestionale_config") || "{}")); } catch (e) { /* */ }
    const modoProva = new URLSearchParams(location.search).has("prova") || localStorage.getItem("gestionale_modo") === "prova";
    if (modoProva) A = new Archivio.Prova();
    else if (!cfg.clientId) {
      schermata(`<div class="card login"><h1>Gestionale</h1><p>Per collegarlo al tuo OneDrive inserisci i codici dell'app registrata su Microsoft Entra (vedi la guida).</p>
        <form id="fcfg"><div class="f"><div class="w2"><label>ID applicazione (client)</label><input name="clientId" required placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"></div>
        <div class="w2"><label>ID directory (tenant)</label><input name="tenantId" required placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"></div>
        <div class="w2"><label>Cartella su OneDrive</label><input name="cartella" value="Gestionale"></div></div>
        <div class="row"><button>Continua</button></div></form>
        <p class="mut">Oppure <a href="#" id="lnkProva">provalo senza account</a> (i dati restano solo in questo browser).</p></div>`);
      $("#fcfg").onsubmit = e => { e.preventDefault(); localStorage.setItem("gestionale_config", JSON.stringify(Object.fromEntries(new FormData(e.target)))); location.reload(); };
      $("#lnkProva").onclick = e => { e.preventDefault(); localStorage.setItem("gestionale_modo", "prova"); location.reload(); };
      return;
    } else A = new Archivio.OneDrive(cfg);

    try {
      if (!(await A.avvia())) {
        schermata(`<div class="card login"><h1>Gestionale</h1><p>Accedi con il tuo account Microsoft 365: i dati vengono salvati nella cartella <b>${h(cfg.cartella || "Gestionale")}</b> del tuo OneDrive.</p>
          <div class="row"><button id="btnLogin">Accedi con Microsoft</button></div>
          <p class="mut"><a href="#" id="lnkReset">Cambia codici dell'app</a></p></div>`);
        $("#btnLogin").onclick = () => A.accedi();
        $("#lnkReset").onclick = e => { e.preventDefault(); localStorage.removeItem("gestionale_config"); location.reload(); };
        return;
      }
      busy("Carico i dati da OneDrive…");
      await carica();
    } catch (e) {
      console.error(e);
      busy();
      schermata(`<div class="card login"><h1>Gestionale</h1><p class="err">${h(e.message || e)}</p><div class="row"><button onclick="location.reload()">Riprova</button>
        <button class="sec" onclick="localStorage.removeItem('gestionale_config');localStorage.removeItem('gestionale_modo');location.reload()">Ricomincia configurazione</button></div></div>`);
      return;
    }
    busy();
    $("#schermata").hidden = true; $("#app").hidden = false;
    $("#utente").textContent = A.prova ? "PROVA" : (A.utente || "").split(" ")[0];
    if (A.prova) document.body.classList.add("modo-prova");
    render();
    // ricarica i dati quando si torna sull'app (es. dopo aver usato il telefono)
    document.addEventListener("visibilitychange", () => {
      const liste = ["cruscotto", "fatture", "fattura", "banca", "spese", "clienti", "commercialista"];
      if (document.visibilityState === "visible" && !A.prova && liste.includes(rotta().nome))
        carica().then(render).catch(() => {});
    });
  }

  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
  avvia();
})();

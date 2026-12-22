/* Logica: estratto conto, stato fatture, abbinamenti, riepiloghi. Nessun accesso a DOM o rete. */
(function (root) {
  "use strict";

  const CAMPI = ["data", "valuta", "descrizione", "importo", "dare", "avere"];
  const PAROLE = {
    data: ["data contabile", "data operazione", "data op", "data reg", "data"],
    valuta: ["data valuta", "valuta"],
    descrizione: ["descrizione", "causale", "dettaglio", "operazione", "movimento"],
    importo: ["importo", "ammontare"],
    dare: ["dare", "uscite", "addebiti", "addebito"],
    avere: ["avere", "entrate", "accrediti", "accredito"],
  };
  const CATEGORIE_MOV = ["", "Incasso fattura", "Pagamento fornitore", "F24 / tasse", "Banca: commissioni", "Addebito carta",
    "Carburante / auto", "Pedaggi", "Spese trasferta", "Prelievo / personale", "Giroconto", "Altro"];
  const CATEGORIE_SPESE = ["Vitto", "Alloggio", "Carburante", "Pedaggi", "Parcheggi", "Treno/aereo/taxi",
    "Rimborso km", "Materiale/attrezzatura", "Telefono/internet", "Software", "Altro"];

  const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100;
  const oggi = () => { const d = new Date(); return isoDate(d); };
  const isoDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  // ------------------------------------------------------------ CSV
  function parseCsv(text) {
    const first = text.split(/\r?\n/).slice(0, 30).join("\n");
    const delim = [";", "\t", ",", "|"].reduce((best, d) => (first.split(d).length > first.split(best).length ? d : best), ";");
    const rows = []; let row = [], cell = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cell.trim()); cell = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text[i + 1] === "\n") i++;
        row.push(cell.trim()); rows.push(row); row = []; cell = "";
      } else cell += ch;
    }
    if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
    return rows;
  }

  function trovaIntestazione(rows) {
    const k = [...PAROLE.importo, ...PAROLE.dare, ...PAROLE.avere];
    for (let i = 0; i < Math.min(rows.length, 60); i++) {
      const low = rows[i].map(c => String(c).toLowerCase());
      if (low.some(c => c.startsWith("data")) && low.some(c => k.some(p => c.includes(p)))) return i;
    }
    return 0;
  }

  const eCarta = header => { const low = header.map(c => String(c).toLowerCase().trim()); return low.includes("nr carta") && low.some(c => c.startsWith("importo in euro")); };

  function proponiMappa(header) {
    const low = header.map(c => String(c).toLowerCase().trim());
    if (eCarta(header)) {
      const i = k => low.findIndex(c => c.startsWith(k));
      return { data: i("data acquisto"), valuta: i("data registr"), descrizione: i("descrizione"), importo: i("importo in euro"), dare: -1, avere: -1 };
    }
    const m = {};
    const usati = () => Object.values(m);
    for (const campo of ["valuta", "dare", "avere", "importo", "descrizione", "data"]) {
      outer: for (const p of PAROLE[campo]) {
        for (let i = 0; i < low.length; i++) {
          if (usati().includes(i)) continue;
          const c = low[i];
          if (campo === "valuta" && (c.includes("importo") || c.includes("originale"))) continue;
          if ((c === p || c.includes(p)) && !(campo === "data" && c.includes("valuta"))) { m[campo] = i; break outer; }
        }
      }
    }
    const out = {};
    for (const c of CAMPI) out[c] = m[c] ?? -1;
    return out;
  }

  function parseImporto(s) {
    s = String(s == null ? "" : s).replace(/€|EUR|\s|\u00a0/g, "").trim();
    if (!s) return null;
    const neg = s.startsWith("-") || (s.startsWith("(") && s.endsWith(")")) || s.endsWith("-");
    s = s.replace(/^[-+(]+|[-+)]+$/g, "");
    if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
    else if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
    const v = Number(s);
    if (!isFinite(v) || s === "") return null;
    return neg ? -v : v;
  }

  function parseData(s) {
    s = String(s == null ? "" : s).trim().slice(0, 10);
    let m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
    if (m) {
      let y = +m[3]; if (y < 100) y += 2000;
      const d = new Date(y, +m[2] - 1, +m[1]);
      if (d.getDate() === +m[1]) return isoDate(d);
    }
    m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
    if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    return null;
  }

  function hash(str) { // FNV-1a 53 bit
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }

  function converti(rows, h, mappa) {
    const col = (r, k) => { const i = mappa[k]; return i >= 0 && i < r.length ? r[i] : ""; };
    const out = [], visti = {};
    for (const r of rows.slice(h + 1)) {
      const data = parseData(col(r, "data"));
      if (!data) continue;
      let imp;
      if (mappa.importo >= 0) imp = parseImporto(col(r, "importo"));
      else {
        const d = parseImporto(col(r, "dare")), a = parseImporto(col(r, "avere"));
        if (d == null && a == null) continue;
        imp = (a ? Math.abs(a) : 0) - (d ? Math.abs(d) : 0);
      }
      if (imp == null || Math.abs(imp) < 0.005) continue;
      const descrizione = String(col(r, "descrizione")).replace(/\s+/g, " ").trim();
      const chiave = `${data}|${imp.toFixed(2)}|${descrizione}`;
      visti[chiave] = (visti[chiave] || 0) + 1;
      out.push({ data, valuta: parseData(col(r, "valuta")) || "", descrizione, importo: r2(imp), hash: hash(chiave + "|" + visti[chiave]) });
    }
    return out;
  }

  function categoriaAuto(d, imp) {
    d = d.toUpperCase();
    if (d.includes("F24") || d.includes("DELEGA")) return "F24 / tasse";
    if (["COMMISSION", "CANONE", "COMPETENZE", "IMPOSTA DI BOLLO"].some(k => d.includes(k))) return "Banca: commissioni";
    if (d.includes("PRELIEVO") && imp < 0) return "Prelievo / personale";
    if (d.includes("GIROCONTO")) return "Giroconto";
    if (d.includes("CARTA DEL CREDITO COOPERATIVO") || d.includes("DIRECT ISSUING")) return "Addebito carta";
    if (/^ASPIT\b|AUTOSTRAD|TELEPASS/.test(d)) return "Pedaggi";
    if (/\b(ENI|Q8|ESSO|AGIP|TAMOIL|IP|API)\b.*(STAZ|SERV|CARB)|CARBURANT|DISTRIB/.test(d)) return "Carburante / auto";
    if (/\b(BAR|AUTOGRILL|RISTOR|TRATTORIA|PIZZ|OSTERIA|HOTEL|ALBERGO|CAFFE)/.test(d) && imp < 0) return "Spese trasferta";
    return "";
  }

  // ------------------------------------------------------------ fatture
  function statoFatture(dati) {
    const pagato = {};
    for (const m of dati.movimenti) if (m.fattura_id) pagato[m.fattura_id] = (pagato[m.fattura_id] || 0) + Math.abs(m.importo);
    const og = oggi();
    const chiuso = String((dati.impostazioni && dati.impostazioni.pagate_fino) || "").trim();
    return dati.fatture.map(f => {
      const p = r2(pagato[f.id] || 0);
      let stato;
      if (f.tipo_documento === "TD04" || f.tipo_documento === "TD08") stato = "nota credito";
      else if (/^TD(16|17|18|19|28)$/.test(f.tipo_documento || "")) stato = "autofattura";
      else if (f.pagata_manuale || p >= f.da_pagare - 0.01 || (chiuso && f.data.slice(0, 4) <= chiuso)) stato = "pagata";
      else if (f.tipo === "ricevuta" && (f.modalita === "MP08" || f.modalita === "MP01") && !p) stato = "pagata";
      else if (p > 0) stato = "parziale";
      else if (f.scadenza && f.scadenza < og) stato = "scaduta";
      else stato = "aperta";
      const residuo = ["pagata", "nota credito", "autofattura"].includes(stato) ? 0 : r2(Math.max(f.da_pagare - p, 0));
      return { ...f, pagato: p, stato, residuo };
    });
  }

  const STOP = ["SRL", "SPA", "SNC", "SAS", "SOCIETA", "DITTA", "INDUSTRIA", "ITALIA", "S.R.L.", "S.P.A."];
  const aperta = f => ["aperta", "scaduta", "parziale"].includes(f.stato);

  function candidati(mov, fattureStato) {
    const tipo = mov.importo > 0 ? "emessa" : "ricevuta";
    const imp = Math.abs(mov.importo);
    const descr = (mov.descrizione || "").toUpperCase();
    const compatta = descr.replace(/\s/g, "");
    const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const out = [];
    const carta = mov.conto === "Carta";
    for (const f of fattureStato) {
      if (f.tipo !== tipo) continue;
      const implicita = f.tipo === "ricevuta" && f.stato === "pagata" && !f.pagato && !f.pagata_manuale && (f.modalita === "MP08" || f.modalita === "MP01");
      if (!aperta(f) && !implicita) continue;
      const residuo = implicita ? f.da_pagare : f.residuo;
      let s = 0;
      if (Math.abs(residuo - imp) < 0.01) s += 50;
      else if (Math.abs(f.da_pagare - imp) < 0.01) s += 40;
      if (carta && s >= 40 && mov.data && f.data && Math.abs(new Date(f.data) - new Date(mov.data)) / 86400000 <= 5) s += 20;
      if (numeroCitato(f, descr)) s += 30;
      const parole = ((f.controparte || "").toUpperCase().match(/[A-Z0-9]{4,}/g) || []).filter(w => !STOP.includes(w));
      if (parole.some(w => descr.includes(w))) s += 20;
      if (mov.data && f.data && mov.data < f.data) {
        const giorni = (new Date(f.data) - new Date(mov.data)) / 86400000;
        if (giorni > 45) s -= 30; // pagamento anticipato (proforma) ammesso fino a 45 giorni prima
      }
      if (s >= 50 && s < 70 && tipo === "ricevuta" && /RI\.?BA\b|RIBA/.test(descr) && mov.data >= f.data &&
          fattureStato.filter(x => x.tipo === tipo && aperta(x) && Math.abs(x.residuo - imp) < 0.01).length === 1) s += 20;
      if (s >= 20) out.push({ s, f: implicita ? { ...f, residuo } : f });
    }
    return out.sort((a, b) => b.s - a.s || (a.f.data < b.f.data ? -1 : 1));
  }

  /** true se la causale cita il numero della fattura (es. "FT.77/26", "FPR 84/26", "SALDO FATTURA N. 66", "RIF. 2026 67"). */
  function numeroCitato(f, descrU) {
    const num = (f.numero || "").toUpperCase();
    const n = (num.match(/\d+/) || [""])[0].replace(/^0+/, "");
    if (!n) return false;
    const anno = (f.data || "").slice(0, 4), aa = anno.slice(2);
    const compatta = descrU.replace(/\s/g, "");
    if (num.replace(/\s/g, "").length > n.length + 1 && compatta.includes(num.replace(/\s/g, ""))) return true;
    if (anno && new RegExp("RIF\\.?\\W*" + anno + "\\W+0*" + n + "(?!\\d)").test(descrU)) return true;
    const re = new RegExp("(FATTURA|FATT|FT|FAT|FPR|N\\.|NR|N°|NUM|RIF|SALDO|S\\.?DO|ACCONTO)\\W{0,8}(?:(?:N|NR|N°|FPR)\\W{0,3})*0*" + n + "(?!\\d)(?:\\s*[/-]\\s*(\\d{2,4}))?", "g");
    let m;
    while ((m = re.exec(descrU))) {
      if (!m[2]) return true;
      const y = m[2];
      if (y === anno || y === aa) return true;
    }
    return false;
  }

  /** Abbina in automatico; modifica dati.movimenti; restituisce il numero di abbinamenti */
  function abbinaAutomatico(dati) {
    let n = 0;
    const movs = dati.movimenti.filter(m => !m.fattura_id).sort((a, b) => (a.data < b.data ? -1 : 1));
    for (const m of movs) {
      const c = candidati(m, statoFatture(dati));
      if (!c.length) continue;
      const top = c[0].s;
      if (top >= 70 && c.filter(x => x.s === top).length === 1) {
        m.fattura_id = c[0].f.id;
        m.categoria = m.importo > 0 ? "Incasso fattura" : "Pagamento fornitore";
        n++;
      }
    }
    return n;
  }

  function riepilogoMesi(em, ric, mov, sp) {
    const r = {};
    const g = m => (r[m] = r[m] || { vendite: 0, iva_debito: 0, acquisti: 0, iva_credito: 0, entrate: 0, uscite: 0, note_spese: 0 });
    for (const f of em) { const x = g(f.data.slice(0, 7)); x.vendite += f.imponibile; x.iva_debito += f.iva; }
    for (const f of ric) { const x = g(f.data.slice(0, 7)); x.acquisti += f.imponibile; x.iva_credito += f.iva; }
    for (const m of mov) { if (m.conto === "Carta") continue; const x = g(m.data.slice(0, 7)); if (m.importo > 0) x.entrate += m.importo; else x.uscite -= m.importo; }
    for (const s of sp) g(s.data.slice(0, 7)).note_spese += s.importo;
    return Object.keys(r).sort().map(m => {
      const x = r[m];
      for (const k in x) x[k] = r2(x[k]);
      x.saldo_iva = r2(x.iva_debito - x.iva_credito);
      return [m, x];
    });
  }

  // ------------------------------------------------------------ report Excel di Aruba
  function dataCella(v) {
    if (v instanceof Date) return isoDate(new Date(v.getTime() + 12 * 3600 * 1000));
    if (typeof v === "number" && v > 20000 && v < 80000) return isoDate(new Date(Math.round((v - 25569) * 86400000) + 12 * 3600 * 1000));
    return parseData(String(v || "").slice(0, 10)) || "";
  }
  const numCella = v => (typeof v === "number" ? v : (parseImporto(v) || 0));

  /** rows: righe del foglio (header:1). Restituisce null se non è un report Aruba, altrimenti {tipo, fatture:[...]} */
  function leggiReportAruba(rows) {
    const hi = rows.findIndex(r => r.some(c => String(c).trim() === "Nome file") && r.some(c => String(c).trim() === "Numero"));
    if (hi < 0) return null;
    const head = rows[hi].map(c => String(c).trim());
    const col = n => head.indexOf(n);
    const tipo = col("Cliente") >= 0 ? "emessa" : col("Fornitore") >= 0 ? "ricevuta" : null;
    if (!tipo) return null;
    const cCp = col(tipo === "emessa" ? "Cliente" : "Fornitore");
    const cPag = col(tipo === "emessa" ? "Incassi" : "Pagamenti");
    const cImp = head.map((h, i) => (/^Totale imponibile|^Totale (escluso|non soggetto|non imponibile|esente|regime|inversione|importo assoggettato)/.test(h) ? i : -1)).filter(i => i >= 0);
    const g = (r, n) => { const i = col(n); return i >= 0 ? r[i] : ""; };
    const fatture = [];
    for (const r of rows.slice(hi + 1)) {
      const numero = String(g(r, "Numero") || "").trim();
      const data = dataCella(g(r, "Data documento"));
      if (!numero || !data) continue;
      const td = (String(g(r, "Tipo documento")).match(/TD\d{2}/) || ["TD01"])[0];
      const segno = td === "TD04" || td === "TD08" ? -1 : 1;
      const imponibile = r2(cImp.reduce((a, i) => a + numCella(r[i]), 0));
      const iva = r2(numCella(g(r, "Totale IVA")));
      const totale = r2(numCella(g(r, "Totale documento")) || imponibile + iva);
      const netto = numCella(g(r, "Netto a pagare"));
      const pag = String(cPag >= 0 ? r[cPag] : "").trim().toLowerCase();
      fatture.push({
        tipo, tipo_documento: td, numero, data,
        controparte: String(r[cCp] || "").trim(),
        piva_controparte: String(g(r, "P.IVA") || g(r, "Codice Fiscale") || "").trim(),
        descrizione: "", righe: [],
        imponibile: segno * imponibile, iva: segno * iva, totale: segno * totale, ritenuta: 0,
        da_pagare: r2(netto || totale), scadenza: "",
        pagata_manuale: !!pag && !pag.startsWith("non") && /(incassat|pagat)/.test(pag),
        modalita: (String(g(r, "Metodo di pagamento") || "").match(/MP\d{2}/) || [""])[0],
        nome_file: String(g(r, "Nome file") || "").trim(),
        codice_destinatario: String(g(r, "Indirizzo telematico") || "").trim(),
      });
    }
    return { tipo, fatture };
  }

  const api = { eCarta, leggiReportAruba, dataCella, CAMPI, CATEGORIE_MOV, CATEGORIE_SPESE, parseCsv, trovaIntestazione, proponiMappa, parseImporto, parseData,
    converti, categoriaAuto, statoFatture, candidati, numeroCitato, abbinaAutomatico, riepilogoMesi, r2, oggi, isoDate, hash };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Logica = api;
})(typeof window !== "undefined" ? window : globalThis);

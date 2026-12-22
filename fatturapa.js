/* Lettura e creazione fatture elettroniche FatturaPA (FPR12). */
(function (root) {
  "use strict";

  const NATURE = {
    "N1": "Escluse ex art. 15",
    "N2.1": "Non soggette art. 7-7septies",
    "N2.2": "Non soggette - altri casi",
    "N3.1": "Non imponibili - esportazioni",
    "N3.2": "Non imponibili - cessioni intracomunitarie",
    "N3.5": "Non imponibili - dichiarazione d'intento",
    "N4": "Esenti",
    "N6.3": "Inversione contabile - subappalto edilizia",
    "N6.7": "Inversione contabile - prestazioni comparto edile",
    "N6.9": "Inversione contabile - altri casi",
  };

  // ------------------------------------------------------------ p7m / ASN.1
  function startsXml(u8) {
    let i = 0;
    if (u8[0] === 0xef && u8[1] === 0xbb && u8[2] === 0xbf) i = 3;
    while (i < u8.length && (u8[i] === 0x20 || u8[i] === 0x0a || u8[i] === 0x0d || u8[i] === 0x09)) i++;
    return u8[i] === 0x3c;
  }

  function concat(parts) {
    const n = parts.reduce((a, p) => a + p.length, 0);
    const out = new Uint8Array(n);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  // Parser BER minimale: restituisce [{tag, constructed, content(Uint8Array)|children, end}]
  function berParse(u8, start, end, depth) {
    const nodes = [];
    let i = start;
    while (i < end) {
      if (u8[i] === 0 && u8[i + 1] === 0) return { nodes, next: i + 2 };
      const tag = u8[i++];
      const constructed = !!(tag & 0x20);
      if ((tag & 0x1f) === 0x1f) { while (u8[i] & 0x80) i++; i++; }
      let len = u8[i++];
      let indefinite = false;
      if (len === 0x80) indefinite = true;
      else if (len & 0x80) {
        const nb = len & 0x7f;
        len = 0;
        for (let k = 0; k < nb; k++) len = len * 256 + u8[i++];
      }
      const node = { tag, constructed };
      if (constructed) {
        if (depth > 40) throw new Error("ASN.1 troppo profondo");
        const r = berParse(u8, i, indefinite ? end : i + len, depth + 1);
        node.children = r.nodes;
        i = indefinite ? r.next : i + len;
      } else {
        node.content = u8.subarray(i, i + len);
        i += len;
      }
      nodes.push(node);
    }
    return { nodes, next: i };
  }

  function octetContent(node) {
    if (!node.constructed) return node.content;
    return concat(node.children.map(octetContent));
  }

  function cercaXml(nodes) {
    for (const n of nodes) {
      if ((n.tag & 0x1f) === 0x04) { // OCTET STRING
        const c = octetContent(n);
        if (c && startsXml(c)) return c;
      }
      if (n.constructed) {
        const r = cercaXml(n.children);
        if (r) return r;
      }
    }
    return null;
  }

  function b64ToU8(s) {
    const bin = atob(s.replace(/[^A-Za-z0-9+/=]/g, ""));
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }

  /** Da un file .xml o .p7m (DER o base64) restituisce il testo XML. */
  function estraiXml(buf) {
    let u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    if (startsXml(u8)) return new TextDecoder("utf-8").decode(u8).replace(/^\uFEFF/, "").trim();
    if (u8[0] === 0x4d && u8[1] === 0x49) { // "MI" base64
      try { u8 = b64ToU8(new TextDecoder("ascii").decode(u8)); } catch (e) { /* ignore */ }
    }
    try {
      const r = cercaXml(berParse(u8, 0, u8.length, 0).nodes);
      if (r) return new TextDecoder("utf-8").decode(r).replace(/^\uFEFF/, "").trim();
    } catch (e) { /* fallback */ }
    const txt = new TextDecoder("latin1").decode(u8);
    const a = txt.indexOf("<?xml"), b = txt.lastIndexOf("FatturaElettronica>");
    if (a >= 0 && b > a) {
      const bytes = u8.subarray(a, b + "FatturaElettronica>".length);
      return new TextDecoder("utf-8").decode(bytes);
    }
    throw new Error("XML non trovato nel file firmato");
  }

  // ------------------------------------------------------------ lettura
  const kids = (el, name) => Array.from(el.childNodes || []).filter(n => n.nodeType === 1 && (n.localName || n.nodeName.split(":").pop()) === name);
  function find(el, path) {
    let cur = [el];
    for (const p of path.split("/")) {
      cur = cur.flatMap(c => kids(c, p));
      if (!cur.length) return [];
    }
    return cur;
  }
  const t = (el, path, def = "") => { const r = find(el, path); return r.length && r[0].textContent ? r[0].textContent.trim() : def; };
  const num = s => { const v = parseFloat(String(s || "0").trim()); return isFinite(v) ? v : 0; };
  const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100;

  function soggetto(p) {
    const da = find(p, "DatiAnagrafici")[0];
    const den = t(da, "Anagrafica/Denominazione") || (t(da, "Anagrafica/Nome") + " " + t(da, "Anagrafica/Cognome")).trim();
    return {
      denominazione: den,
      paese: t(da, "IdFiscaleIVA/IdPaese") || "IT",
      piva: t(da, "IdFiscaleIVA/IdCodice"),
      cf: t(da, "CodiceFiscale"),
      indirizzo: (t(p, "Sede/Indirizzo") + " " + t(p, "Sede/NumeroCivico")).trim(),
      cap: t(p, "Sede/CAP"), comune: t(p, "Sede/Comune"),
      provincia: t(p, "Sede/Provincia"), nazione: t(p, "Sede/Nazione") || "IT",
    };
  }

  function leggiFattura(xmlText, DP) {
    const doc = new (DP || root.DOMParser)().parseFromString(xmlText, "text/xml");
    const rootEl = doc.documentElement;
    if (!rootEl || /parsererror/i.test(rootEl.nodeName)) throw new Error("XML non valido");
    const header = find(rootEl, "FatturaElettronicaHeader")[0];
    if (!header) throw new Error("non è una fattura elettronica");
    const ced = soggetto(find(header, "CedentePrestatore")[0]);
    const ces = soggetto(find(header, "CessionarioCommittente")[0]);
    ces.codice_destinatario = t(header, "DatiTrasmissione/CodiceDestinatario");
    ces.pec = t(header, "DatiTrasmissione/PECDestinatario");
    return find(rootEl, "FatturaElettronicaBody").map(body => {
      const dgd = find(body, "DatiGenerali/DatiGeneraliDocumento")[0];
      const tipo = t(dgd, "TipoDocumento");
      const riep = find(body, "DatiBeniServizi/DatiRiepilogo");
      const imponibile = riep.reduce((a, r) => a + num(t(r, "ImponibileImporto")), 0);
      const iva = riep.reduce((a, r) => a + num(t(r, "Imposta")), 0);
      const totale = num(t(dgd, "ImportoTotaleDocumento")) || r2(imponibile + iva);
      const ritenuta = find(dgd, "DatiRitenuta").reduce((a, r) => a + num(t(r, "ImportoRitenuta")), 0);
      const pag = find(body, "DatiPagamento/DettaglioPagamento");
      const impPag = pag.reduce((a, p) => a + num(t(p, "ImportoPagamento")), 0);
      const scad = pag.map(p => t(p, "DataScadenzaPagamento")).filter(Boolean).sort();
      const righe = find(body, "DatiBeniServizi/DettaglioLinee").map(l => ({
        descrizione: t(l, "Descrizione"), quantita: t(l, "Quantita"), prezzo: t(l, "PrezzoUnitario"),
        totale: t(l, "PrezzoTotale"), aliquota: t(l, "AliquotaIVA"),
      }));
      const segno = (tipo === "TD04" || tipo === "TD08") ? -1 : 1;
      return {
        tipo_documento: tipo, numero: t(dgd, "Numero"), data: t(dgd, "Data"),
        imponibile: segno * r2(imponibile), iva: segno * r2(iva), totale: segno * r2(totale),
        ritenuta: r2(ritenuta), da_pagare: r2(impPag || (totale - ritenuta)),
        scadenza: scad.length ? scad[scad.length - 1] : "",
        modalita: pag.length ? t(pag[0], "ModalitaPagamento") : "",
        descrizione: righe.slice(0, 3).map(r => r.descrizione).filter(Boolean).join(" | ").slice(0, 300),
        righe: righe.slice(0, 50), cedente: ced, cessionario: ces,
      };
    });
  }

  /** true se il nome file sembra una notifica SdI e non una fattura */
  const eNotifica = nome => /_(MT|RC|NS|DT|EC|SE|AT|MC|NE)_/i.test(nome);

  // ------------------------------------------------------------ creazione
  const dec = (v, n = 2) => (Math.round((Number(v) + Number.EPSILON) * Math.pow(10, n)) / Math.pow(10, n)).toFixed(n);
  const x = s => String(s == null ? "" : s).trim().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const toNum = s => { const v = parseFloat(String(s == null ? "" : s).replace(",", ".")); return isFinite(v) ? v : 0; };

  function calcola(righe) {
    const out = [], riep = new Map();
    for (const r of righe) {
      const q = toNum(r.quantita || 1), p = toNum(r.prezzo), aliq = toNum(r.aliquota);
      const nat = aliq === 0 ? (r.natura || "") : "";
      const tot = Number(dec(q * p));
      out.push({ ...r, q, p, aliq, nat, tot });
      const k = aliq + "|" + nat;
      riep.set(k, (riep.get(k) || 0) + tot);
    }
    const riepilogo = [...riep.entries()].map(([k, imp]) => {
      const [aliq, nat] = k.split("|");
      return { aliq: Number(aliq), nat, imp: Number(dec(imp)), imposta: Number(dec(imp * Number(aliq) / 100)) };
    });
    const imponibile = Number(dec(riepilogo.reduce((a, r) => a + r.imp, 0)));
    const iva = Number(dec(riepilogo.reduce((a, r) => a + r.imposta, 0)));
    return { righe: out, riepilogo, imponibile, iva, totale: Number(dec(imponibile + iva)) };
  }

  const anagXml = (den, nome, cognome) => den
    ? `<Anagrafica><Denominazione>${x(den)}</Denominazione></Anagrafica>`
    : `<Anagrafica><Nome>${x(nome)}</Nome><Cognome>${x(cognome)}</Cognome></Anagrafica>`;
  const sedeXml = (ind, cap, com, prov, naz) => {
    naz = (naz || "IT").toUpperCase();
    const p = prov && naz === "IT" ? `<Provincia>${x(prov).toUpperCase()}</Provincia>` : "";
    return `<Sede><Indirizzo>${x(ind)}</Indirizzo><CAP>${x(cap) || "00000"}</CAP><Comune>${x(com)}</Comune>${p}<Nazione>${x(naz)}</Nazione></Sede>`;
  };

  /** imp: impostazioni; cli: cliente; doc: {numero,data,scadenza,causale,righe,bollo}; progressivo: intero */
  function generaXml(imp, cli, doc, progressivo) {
    const c = calcola(doc.righe);
    const piva = String(imp.piva || "").trim().toUpperCase().replace(/^IT/, "");
    const cfTr = String(imp.cf || piva).trim().toUpperCase();
    const prog = String(progressivo).padStart(5, "0");
    const paeseCli = (cli.paese || "IT").toUpperCase();
    let codDest = String(cli.codice_destinatario || "").trim().toUpperCase();
    if (!codDest) codDest = paeseCli !== "IT" ? "XXXXXXX" : "0000000";
    const pec = cli.pec && codDest === "0000000" ? `<PECDestinatario>${x(cli.pec)}</PECDestinatario>` : "";
    let cesId = "";
    if (cli.piva) cesId += `<IdFiscaleIVA><IdPaese>${x(paeseCli)}</IdPaese><IdCodice>${x(cli.piva)}</IdCodice></IdFiscaleIVA>`;
    if (cli.cf) cesId += `<CodiceFiscale>${x(cli.cf).toUpperCase()}</CodiceFiscale>`;
    const linee = c.righe.map((r, i) =>
      `<DettaglioLinee><NumeroLinea>${i + 1}</NumeroLinea><Descrizione>${x(r.descrizione).slice(0, 1000)}</Descrizione>` +
      `<Quantita>${dec(r.q)}</Quantita><PrezzoUnitario>${dec(r.p)}</PrezzoUnitario><PrezzoTotale>${dec(r.tot)}</PrezzoTotale>` +
      `<AliquotaIVA>${dec(r.aliq)}</AliquotaIVA>${r.nat ? `<Natura>${r.nat}</Natura>` : ""}</DettaglioLinee>`).join("");
    const riep = c.riepilogo.map(r => r.nat
      ? `<DatiRiepilogo><AliquotaIVA>${dec(r.aliq)}</AliquotaIVA><Natura>${r.nat}</Natura><ImponibileImporto>${dec(r.imp)}</ImponibileImporto><Imposta>${dec(r.imposta)}</Imposta><RiferimentoNormativo>${x(NATURE[r.nat] || "Operazione senza IVA")}</RiferimentoNormativo></DatiRiepilogo>`
      : `<DatiRiepilogo><AliquotaIVA>${dec(r.aliq)}</AliquotaIVA><ImponibileImporto>${dec(r.imp)}</ImponibileImporto><Imposta>${dec(r.imposta)}</Imposta><EsigibilitaIVA>I</EsigibilitaIVA></DatiRiepilogo>`).join("");
    const bollo = doc.bollo ? "<DatiBollo><BolloVirtuale>SI</BolloVirtuale><ImportoBollo>2.00</ImportoBollo></DatiBollo>" : "";
    const causale = doc.causale ? `<Causale>${x(doc.causale).slice(0, 200)}</Causale>` : "";
    const iban = imp.iban ? `<IBAN>${x(imp.iban).replace(/\s/g, "").toUpperCase()}</IBAN>` : "";
    const cfCed = imp.cf ? `<CodiceFiscale>${x(imp.cf).toUpperCase()}</CodiceFiscale>` : "";
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<p:FatturaElettronica versione="FPR12" xmlns:ds="http://www.w3.org/2000/09/xmldsig#" xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2 http://www.fatturapa.gov.it/export/fatturazione/sdi/fatturapa/v1.2/Schema_del_file_xml_FatturaPA_versione_1.2.xsd">
<FatturaElettronicaHeader>
<DatiTrasmissione><IdTrasmittente><IdPaese>IT</IdPaese><IdCodice>${x(cfTr)}</IdCodice></IdTrasmittente><ProgressivoInvio>${prog}</ProgressivoInvio><FormatoTrasmissione>FPR12</FormatoTrasmissione><CodiceDestinatario>${codDest}</CodiceDestinatario>${pec}</DatiTrasmissione>
<CedentePrestatore><DatiAnagrafici><IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>${x(piva)}</IdCodice></IdFiscaleIVA>${cfCed}${anagXml(imp.denominazione, imp.nome, imp.cognome)}<RegimeFiscale>${x(imp.regime || "RF01")}</RegimeFiscale></DatiAnagrafici>${sedeXml(imp.indirizzo, imp.cap, imp.comune, imp.provincia, "IT")}</CedentePrestatore>
<CessionarioCommittente><DatiAnagrafici>${cesId}${anagXml(cli.denominazione)}</DatiAnagrafici>${sedeXml(cli.indirizzo, cli.cap, cli.comune, cli.provincia, cli.nazione)}</CessionarioCommittente>
</FatturaElettronicaHeader>
<FatturaElettronicaBody>
<DatiGenerali><DatiGeneraliDocumento><TipoDocumento>TD01</TipoDocumento><Divisa>EUR</Divisa><Data>${x(doc.data)}</Data><Numero>${x(doc.numero)}</Numero>${bollo}<ImportoTotaleDocumento>${dec(c.totale)}</ImportoTotaleDocumento>${causale}</DatiGeneraliDocumento></DatiGenerali>
<DatiBeniServizi>${linee}${riep}</DatiBeniServizi>
<DatiPagamento><CondizioniPagamento>TP02</CondizioniPagamento><DettaglioPagamento><ModalitaPagamento>MP05</ModalitaPagamento><DataScadenzaPagamento>${x(doc.scadenza || doc.data)}</DataScadenzaPagamento><ImportoPagamento>${dec(c.totale)}</ImportoPagamento>${iban}</DettaglioPagamento></DatiPagamento>
</FatturaElettronicaBody>
</p:FatturaElettronica>
`;
    return { nome: `IT${piva}_${prog}.xml`, xml, calcolo: c };
  }

  const api = { NATURE, estraiXml, leggiFattura, eNotifica, calcola, generaXml };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FatturaPA = api;
})(typeof window !== "undefined" ? window : globalThis);

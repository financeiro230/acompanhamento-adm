/* ===================== KANBAN ===================== */
"use strict";

const K = { inlineAdd: null, openId: null, dirty: false, editingNote: null };
const getD = id => S.demandas.find(d => d.id === id);

const KF = { filtro: "todos" };
function matchesFilter(it){
  if (!origemOk("kanban", demTipo(it))) return false;
  const f = KF.filtro, today = todayYmd();
  if (f === "alta" || f === "p_alta") return prioKey(it.prioridade) === "alta";
  if (f === "p_media") return prioKey(it.prioridade) === "media";
  if (f === "p_baixa") return prioKey(it.prioridade) === "baixa";
  if (f === "vencido") return !!(it.prazo && it.prazo < today) || (it.checklist||[]).some(c => !c.feito && c.prazo && c.prazo < today);
  if (f === "semana") return !!(it.prazo && it.prazo >= today && it.prazo <= ymd(addDays(new Date(), 7)));
  if (f === "semprazo") return !it.prazo;
  return true;
}
function matchesSearch(it){
  const q = (S.q || "").trim().toLowerCase();
  if (!q) return true;
  const hay = (it.titulo + " " + (it.descricao||"") + " " + (it.historico||[]).filter(h=>h.tipo==="nota").map(h=>h.texto).join(" ") + " " + (it.checklist||[]).map(c=>c.texto).join(" ")).toLowerCase();
  return hay.includes(q);
}

/* ---------- ações ---------- */
function createDemanda({titulo, descricao="", prazo=null, prioridade="normal", status="pendente", dono=S.space, cor=null}){
  const now = Date.now();
  const it = { id: uuid(), dono, titulo: titulo.trim(), descricao: (descricao||"").trim(), status, prioridade, cor: cor || null, anexos: [],
    prazo: prazo || null, checklist: [], criado_em: now, atualizado_em: now, finalizado_em: null, criado_por: S.me.id,
    historico: [actorTag({tipo:"criado", em:now, texto:`Cadastrada em "${colLabel(status)}"`})] };
  if (dono === S.space) S.demandas.push(it);
  renderAll();
  return persist("demandas", it);
}
function updateD(id, mutate){
  const cur = getD(id); if (!cur) return;
  const it = clone(cur); it.historico = it.historico || []; it.checklist = it.checklist || [];
  if (mutate(it) === false) return;
  it.atualizado_em = Date.now();
  Object.assign(cur, it); renderAll();
  return persist("demandas", it);
}
function moveD(id, to){
  const cur = getD(id); if (!cur || cur.status === to) return Promise.resolve();
  const from = cur.status;
  return updateD(id, it => {
    const now = Date.now();
    if (to === FIN){ it.finalizado_em = now; it.historico.push(actorTag({tipo:"final", em:now, de:from, para:FIN, texto:`Finalizada (estava em "${colLabel(from)}")`})); }
    else if (from === FIN){ it.finalizado_em = null; it.historico.push(actorTag({tipo:"status", em:now, de:FIN, para:to, texto:`Reaberta em "${colLabel(to)}"`})); }
    else it.historico.push(actorTag({tipo:"status", em:now, de:from, para:to, texto:`${colLabel(from)} → ${colLabel(to)}`}));
    it.status = to;
  });
}
const addNoteD = (id, texto) => texto.trim() && updateD(id, it => { it.historico.push(actorTag({tipo:"nota", em:Date.now(), texto:texto.trim()})); });
function editD(id, changes){
  const cur = getD(id); if (!cur) return;
  const names = {titulo:"título", descricao:"descrição", prazo:"prazo", prioridade:"prioridade", cor:"cor"};
  const changed = Object.keys(changes).filter(k => (cur[k]||"") !== (changes[k]||""));
  if (!changed.length) return;
  return updateD(id, it => {
    changed.forEach(k => it[k] = changes[k] || (k==="prazo" ? null : ""));
    it.historico.push(actorTag({tipo:"edicao", em:Date.now(), texto:"Alterou " + changed.map(k => difCampo(k, names[k], cur[k], changes[k])).join("; ")}));
  });
}
async function deleteD(id){
  S.demandas = S.demandas.filter(d => d.id !== id); S.selected.delete(id); renderAll();
  await remove("demandas", id);
}
function transferD(id, novoDono){
  const cur = getD(id); if (!cur || cur.dono === novoDono) return;
  const de = perfil(cur.dono), para = perfil(novoDono);
  return updateD(id, it => {
    it.dono = novoDono;
    it.historico.push({tipo:"status", em:Date.now(), texto:`Transferida de ${de?de.nome:"?"} para ${para?para.nome:"?"}`, por:S.me.nome});
  }).then(() => { S.demandas = S.demandas.filter(d => d.id !== id || d.dono === S.space); renderAll(); });
}

/* ---------- render quadro ---------- */
function renderKanban(){
  const v = $("#v-kanban");
  const prioRank = prioRankOf;
  const colHtml = c => {
    const known = new Set([...COLS.map(x => x.key), FIN]);
    const first = (COLS.find(x => x.lado !== "lateral") || COLS[0]).key;
    const list = S.demandas.filter(i => (i.status === c.key || (c.key === first && !known.has(i.status))) && matchesSearch(i) && matchesFilter(i))
      .sort((a,z) => prioRank(a.prioridade)-prioRank(z.prioridade) || (a.prazo||"9999").localeCompare(z.prazo||"9999") || a.criado_em-z.criado_em);
    const cards = list.map(cardHtml).join("") || `<div class="empty">Nada aqui.</div>`;
    const ph = c.key==="rascunhos" ? "Anote livremente… (Enter salva, Shift+Enter pula linha)" : c.key==="ideias" ? "Qual a ideia? (Enter para salvar)" : "Título da demanda… (Enter para salvar)";
    const add = K.inlineAdd === c.key
      ? `<div class="addinline"><textarea id="inl" placeholder="${ph}"></textarea>
         <div class="row"><button class="btn primary sm" data-act="inlsave">Adicionar</button><button class="btn ghost sm" data-act="inlcancel">Cancelar</button></div></div>`
      : `<button class="btn ghost sm addbtn" data-act="inl" data-col="${c.key}">＋ Adicionar</button>`;
    return `<section class="col" data-col="${c.key}" ${c.lado === "lateral" ? "data-lat=\"1\"" : ""}>
      <div class="colhead" ${canMoveCols() ? `draggable="true" data-colkey="${c.key}" title="Arraste para mudar este quadro de lugar"` : ""}>${canMoveCols() ? `<span class="grip">⠿</span>` : ""}<span class="dot" style="background:${c.color}"></span>${esc(c.label)}<span class="count">${list.length}</span>${canMoveCols() ? `<button class="colins" data-colins="${c.key}" title="Criar um quadro novo logo depois deste">＋</button>` : ""}</div>
      <div class="cards">${cards}</div>${add}</section>`;
  };
  const lat = COLS.filter(c => c.lado === "lateral"), pri = COLS.filter(c => c.lado !== "lateral");
  const mob = isMob();
  if (mob && !COLS.find(c => c.key === K.mcol)) K.mcol = firstMain();
  const cnt = c => S.demandas.filter(i => i.status === c.key && matchesSearch(i) && matchesFilter(i)).length;
  const mobCols = () => `<div class="mcols">${[...pri, ...lat].map(c => `<button data-mcol="${c.key}" class="${K.mcol === c.key ? "on" : ""}"><span class="dot" style="background:${c.color}"></span>${esc(c.label)}<b>${cnt(c)}</b></button>`).join("")}${isOwnSpace() ? `<button data-colins="${K.mcol}" title="Novo quadro">＋</button>` : ""}</div>
    <div class="board mob">${colHtml(COLS.find(c => c.key === K.mcol))}</div>`;
  const groups = []; pri.forEach(c => { if (c.junto && groups.length) groups[groups.length - 1].push(c); else groups.push([c]); });
  const ncols = groups.length + (lat.length ? 1 : 0);
  const total = S.demandas.filter(d => d.status !== FIN).length, shown = S.demandas.filter(d => d.status !== FIN && matchesSearch(d) && matchesFilter(d)).length;
  v.innerHTML = `<div class="kbar"><button class="btn primary" data-act="newD">＋ Nova demanda</button>
      <div class="ksearch"><span>🔎</span><input id="kSearch" placeholder="${isMob() ? "Pesquisar demandas…" : "Pesquisar no kanban (título, descrição, atualizações, passos)…"}" value="${esc(S.q||"")}">${S.q ? `<button class="ckb" data-act="kclear" title="Limpar">×</button>` : ""}</div>
      <select class="fld" id="kFiltro" style="width:auto">${[["todos","Todas"],["p_alta","▲ Prioridade alta"],["p_media","◆ Prioridade média"],["p_baixa","▼ Prioridade baixa"],["vencido","Com prazo vencido"],["semana","Prazo nos próximos 7 dias"],["semprazo","Sem prazo"]].map(([k,l]) => `<option value="${k}" ${KF.filtro===k?"selected":""}>${l}</option>`).join("")}</select>
      ${origemSegHtml("kanban", "data-korig")}
      <button class="btn ${KF.soFin ? "primary" : ""}" data-act="sofin" title="Ver só as demandas concluídas (finalizadas)">✅ Só concluídas</button>
      ${KF.soFin ? "" : S.q || KF.filtro !== "todos" || origemVis("kanban") !== "todas" ? `<span class="note">${shown} de ${total}</span>` : ""}
      <div class="spacer"></div>
      ${isOwnSpace() ? `<button class="btn" data-act="cols" title="Meus quadros">⚙<span class="hide-sm"> Meus quadros</span></button>` : ""}</div>
    ${KF.soFin ? soFinHtml() : mob ? mobCols() : `<div class="board" style="grid-template-columns:repeat(${ncols},minmax(230px,1fr))">${lat.length ? `<div class="stack">${lat.map(colHtml).join("")}</div>` : ""}
    ${groups.map(g => g.length > 1 ? `<div class="stack">${g.map(colHtml).join("")}</div>` : colHtml(g[0])).join("")}</div>`}`;
  if (K.inlineAdd){ const t = $("#inl"); t && t.focus(); }
  const ks = $("#kSearch");
  ks.oninput = () => { const pos = ks.selectionStart; S.q = ks.value; $("#search").value = S.q; renderKanban(); const n = $("#kSearch"); n.focus(); n.setSelectionRange(pos, pos); };
  if (K.kFocus){ ks.focus(); ks.setSelectionRange(ks.value.length, ks.value.length); K.kFocus = false; }
  $("#kFiltro").onchange = e => { KF.filtro = e.target.value; renderKanban(); };
  $$("[data-act=sofin]").forEach(b => b.onclick = () => { KF.soFin = !KF.soFin; renderKanban(); });
  $$("[data-korig]").forEach(b => b.onclick = () => { origemSet("kanban", b.dataset.korig); renderKanban(); });
  $$("[data-mcol]").forEach(b => b.onclick = () => { K.mcol = b.dataset.mcol; renderKanban(); });
  const mc = $(".mcols .on"); if (mc) mc.scrollIntoView({ block: "nearest", inline: "center" });
}
// "Só concluídas": as demandas finalizadas (respeita pesquisa, filtro e origem), da mais recente para a mais antiga
function soFinHtml(){
  const l = S.demandas.filter(i => i.status === FIN && matchesSearch(i) && matchesFilter(i)).sort((a, z) => (z.finalizado_em || 0) - (a.finalizado_em || 0));
  return `<div class="sofin"><div class="sofinh">✅ ${l.length} demanda(s) concluída(s) <span class="note">· mais recentes primeiro · clique para abrir</span></div>
    <div class="sofing">${l.map(it => cardHtml(it).replace('<div class="cbody">', `<div class="cbody"><div class="note" style="margin-bottom:4px">✅ Finalizada em ${it.finalizado_em ? new Date(it.finalizado_em).toLocaleDateString("pt-BR") : "—"}</div>`)).join("") || `<div class="empty">Nenhuma demanda concluída ${S.q || KF.filtro !== "todos" || origemVis("kanban") !== "todas" ? "com esse filtro" : "ainda"}.</div>`}</div></div>`;
}
function cardHtml(it){
  const notes = (it.historico||[]).filter(h => h.tipo === "nota");
  const last = notes[notes.length-1];
  const cl = it.checklist || [];
  const cc = cardColor(it.cor), anx = (it.anexos||[]).length;
  return `<article class="card ${S.selected.has(it.id)?"sel":""}${cc.cls}"${cc.st} draggable="true" data-id="${it.id}">
    <input type="checkbox" data-sel="${it.id}" ${S.selected.has(it.id)?"checked":""} title="Selecionar">
    <div class="cbody">
      <div class="ctitle">${esc(it.titulo)}</div>
      ${it.descricao ? `<div class="cdesc">${esc(it.descricao)}</div>` : ""}
      <div class="cmeta">
        ${prioTag(it.prioridade)}${compartBadge(it)}
        ${prazoTag(it.prazo, it.status)}
        ${cl.length ? `<span class="tag ${cl.every(c=>c.feito)?"okt":""}">☑ ${cl.filter(c=>c.feito).length}/${cl.length}</span>` : ""}
        ${(() => { const nx = cl.filter(c => !c.feito && c.prazo).sort((a,b) => a.prazo.localeCompare(b.prazo))[0]; if (!nx || it.status === FIN) return "";
          return `<span class="tag ${nx.prazo < todayYmd() ? "late" : nx.prazo <= ymd(addDays(new Date(),2)) ? "soon" : ""}" title="Próximo passo: ${esc(nx.texto)}">⏰ passo ${fmtYmd(nx.prazo)}</span>`; })()}
        <span title="Cadastrada em ${fmt(it.criado_em)}">📅 ${ago(it.criado_em)}</span>
        ${notes.length ? `<span>💬 ${notes.length}</span>` : ""}
        ${anx ? `<span title="${anx} anexo(s)">📎 ${anx}</span>` : ""}
      </div>
      ${last ? `<div class="lastupd"><b>${fmtD(last.em)}:</b> ${esc(last.texto)}</div>` : ""}
    </div></article>`;
}

/* ---------- finalizadas ---------- */
const FZ = { from: "", to: "", per: "30", tipo: "todos" };
function finMissoes(){
  const out = [];
  for (const ev of (S.eventos || [])){
    if (ev.recorrencia && ev.recorrencia !== "nenhuma"){
      for (const d of (ev.concluidas || [])) out.push({ ev, date: d, em: parseYmd(d).getTime() + 12 * 3600e3, ocorr: true });
    } else if (ev.concluida) out.push({ ev, date: ev.data, em: ev.concluida_em || parseYmd(ev.data).getTime(), ocorr: false });
  }
  return out;
}
function fzRange(){
  const now = new Date(), sod = d => { d.setHours(0,0,0,0); return d; };
  const per = FZ.per;
  if (per === "custom") return [FZ.from ? parseYmd(FZ.from).getTime() : 0, FZ.to ? parseYmd(FZ.to).getTime() + dayMs : Infinity];
  if (["7","30","90"].includes(per)) return [sod(new Date(Date.now() - (+per - 1) * dayMs)).getTime(), Infinity];
  if (per === "today") return [sod(new Date()).getTime(), Infinity];
  if (per === "month") return [new Date(now.getFullYear(), now.getMonth(), 1).getTime(), Infinity];
  if (per === "lastmonth") return [new Date(now.getFullYear(), now.getMonth()-1, 1).getTime(), new Date(now.getFullYear(), now.getMonth(), 1).getTime()];
  return [0, Infinity];
}
function renderFinalizadas(){
  const v = $("#v-finalizadas");
  const [from, to] = fzRange();
  if (FZ.per !== "custom"){ FZ.from = from ? ymd(new Date(from)) : ""; FZ.to = to !== Infinity ? ymd(new Date(to - dayMs)) : ""; }
  const q = (S.q || "").trim().toLowerCase();
  const dem = FZ.tipo === "missoes" ? [] : S.demandas.filter(i => i.status===FIN && matchesSearch(i) && (i.finalizado_em||0)>=from && (i.finalizado_em||0)<to);
  const mis = FZ.tipo === "demandas" ? [] : finMissoes().filter(m => m.em >= from && m.em < to && (!q || (m.ev.titulo + " " + (m.ev.descricao || "")).toLowerCase().includes(q)));
  const rows = [...dem.map(it => ({ k: "d", em: it.finalizado_em || 0, it })), ...mis.map(m => ({ k: "m", em: m.em, m }))].sort((a, z) => z.em - a.em);
  const allOn = dem.length>0 && dem.every(i => S.selected.has(i.id));
  const fmtDay = t => new Date(t).toLocaleDateString("pt-BR");
  v.innerHTML = `<div class="hbar fzbar">
      <select id="hPeriod">${[["all","Todo o período"],["today","Hoje"],["7","Últimos 7 dias"],["30","Últimos 30 dias"],["90","Últimos 90 dias"],["month","Este mês"],["lastmonth","Mês passado"],["custom","Escolher datas…"]].map(([k,l])=>`<option value="${k}" ${k===FZ.per?"selected":""}>${l}</option>`).join("")}</select>
      <label class="fzd">De <input type="date" id="fzFrom" value="${FZ.from}" title="dd/mm/aaaa"></label>
      <label class="fzd">até <input type="date" id="fzTo" value="${FZ.to}" title="dd/mm/aaaa"></label>
      <div class="seg fzt">${[["todos","Tudo"],["demandas","📋 Demandas"],["missoes","🎯 Agenda (missões e eventos)"]].map(([k,l]) => `<button data-fzt="${k}" class="${FZ.tipo===k?"on":""}">${l}</button>`).join("")}</div>
      <span class="note">${dem.length} demanda(s) · ${mis.length} da agenda</span></div>
    <div style="overflow-x:auto"><table><thead><tr>
      <th style="width:32px"><input type="checkbox" id="hAll" data-ids="${dem.map(i=>i.id).join(",")}" ${allOn?"checked":""} title="Selecionar as demandas"></th>
      <th>Item</th><th>Cadastro</th><th>Finalização</th><th class="hide-sm">Duração</th><th class="hide-sm">Atualizações</th></tr></thead>
    <tbody>${rows.map(r => r.k === "d" ? (it => `<tr class="click" data-open="${it.id}">
      <td><input type="checkbox" data-sel="${it.id}" ${S.selected.has(it.id)?"checked":""}></td>
      <td class="t"><span class="fzk">📋 Demanda</span>${esc(it.titulo)}${it.descricao?`<div class="sub">${esc(it.descricao.slice(0,120))}${it.descricao.length>120?"…":""}</div>`:""}</td>
      <td>${fmt(it.criado_em)}</td><td>${fmt(it.finalizado_em)}</td>
      <td class="hide-sm">${it.finalizado_em?dur(it.criado_em,it.finalizado_em):"—"}</td>
      <td class="hide-sm">${(it.historico||[]).filter(h=>h.tipo==="nota").length}</td></tr>`)(r.it)
      : (m => `<tr class="click" data-fzm="${m.ev.id}|${m.date}">
      <td></td>
      <td class="t"><span class="fzk mis">${m.ev.tipo === "missao" ? "🎯 Missão" : "📅 Evento"}${m.ocorr ? " · repete" : ""}</span>${esc(m.ev.titulo)}${m.ev.descricao?`<div class="sub">${esc(m.ev.descricao.slice(0,120))}${m.ev.descricao.length>120?"…":""}</div>`:""}</td>
      <td>${fmt(m.ev.criado_em)}</td><td>${m.ocorr ? fmtDay(m.em) + " <span class=\"note\">(dia da ocorrência)</span>" : fmt(m.em)}</td>
      <td class="hide-sm">${m.ocorr ? "—" : dur(m.ev.criado_em, m.em)}</td>
      <td class="hide-sm">${(m.ev.historico||[]).filter(h=>h.tipo==="nota").length}</td></tr>`)(r.m)).join("")
      || `<tr><td colspan="6" class="empty">Nada finalizado neste período.</td></tr>`}</tbody></table></div>`;
  $("#hPeriod").onchange = e => { FZ.per = e.target.value; renderFinalizadas(); };
  const setD = () => { FZ.per = "custom"; FZ.from = $("#fzFrom").value; FZ.to = $("#fzTo").value; renderFinalizadas(); };
  $("#fzFrom").onchange = setD; $("#fzTo").onchange = setD;
  $$("[data-fzt]").forEach(b => b.onclick = () => { FZ.tipo = b.dataset.fzt; renderFinalizadas(); });
  $$("[data-fzm]").forEach(tr => tr.onclick = () => { const [id, d] = tr.dataset.fzm.split("|"); openEventoPeek(id, d); });
  $("#hAll").onchange = e => { (e.target.dataset.ids||"").split(",").filter(Boolean).forEach(id => e.target.checked ? S.selected.add(id) : S.selected.delete(id)); renderAll(); };
}

/* ---------- lote ---------- */
function renderBatch(){
  const bar = $("#batch");
  const ids = [...S.selected].filter(id => getD(id));
  if (!ids.length || !["kanban","finalizadas","parados"].includes(S.view)){ bar.classList.add("hidden"); return; }
  bar.classList.remove("hidden");
  const inHist = S.view === "finalizadas";
  const opts = COLS.map(c => `<option value="${c.key}">${esc(c.label)}</option>`).join("");
  const others = isAdmin() ? S.perfis.filter(p => p.id !== S.space && p.ativo) : [];
  bar.innerHTML = `<b>${ids.length} selecionada(s)</b>
    <select id="bMove"><option value="">${inHist?"Reabrir em…":"Mover para…"}</option>${opts}</select>
    ${inHist ? "" : `<button class="btn sm ok" data-act="bfin">✓ Finalizar</button>`}
    <button class="btn sm" data-act="bnote">💬 Atualização</button>
    ${others.length ? `<select id="bTransf"><option value="">Passar para…</option>${others.map(p=>`<option value="${p.id}">${esc(p.nome)}</option>`).join("")}</select>` : ""}
    <button class="btn sm danger" data-act="bdel">Excluir</button>
    <button class="btn sm ghost" data-act="bclear" style="color:#c9cfdb">Limpar</button>`;
  $("#bMove").onchange = async e => {
    const to = e.target.value; if (!to) return;
    const list = [...S.selected]; S.selected.clear();
    for (const id of list) await moveD(id, to);
    toast(`${list.length} movida(s) para "${colLabel(to)}".`); renderAll();
  };
  const tr = $("#bTransf");
  if (tr) tr.onchange = e => {
    const to = e.target.value; if (!to) return;
    const list = [...S.selected], p = perfil(to);
    confirmBox(`Passar ${list.length} demanda(s) para ${p.nome}?`, "Elas saem deste espaço e vão para o kanban dessa pessoa, com o histórico.", "Passar", async () => {
      S.selected.clear(); for (const id of list) await transferD(id, to); toast(`Passada(s) para ${p.nome}.`);
    }, "ok");
    e.target.value = "";
  };
}

/* ---------- eventos do quadro ---------- */
document.addEventListener("click", async e => {
  if (!["kanban","finalizadas","parados"].includes(S.view) && !e.target.closest("#batch")) return;
  const sel = e.target.closest("[data-sel]");
  if (sel){ e.stopPropagation(); const id = sel.dataset.sel; sel.checked ? S.selected.add(id) : S.selected.delete(id); renderAll(); return; }
  const act = e.target.closest("[data-act]");
  if (act){
    const a = act.dataset.act;
    if (a==="inl"){ K.inlineAdd = act.dataset.col; renderKanban(); return; }
    if (a==="inlcancel"){ K.inlineAdd = null; renderKanban(); return; }
    if (a==="inlsave"){ saveInline(); return; }
    if (a==="newD"){ openNewDemanda(); return; }
    if (a==="cols"){ openColsEditor(); return; }
    if (a==="kclear"){ S.q = ""; $("#search").value = ""; K.kFocus = true; renderKanban(); return; }
    if (a==="bclear"){ S.selected.clear(); renderAll(); return; }
    if (a==="bfin"){ const list=[...S.selected]; S.selected.clear(); for (const id of list) await moveD(id, FIN); toast(`${list.length} finalizada(s).`); renderAll(); return; }
    if (a==="bdel"){ const list=[...S.selected]; confirmBox(`Excluir ${list.length} demanda(s)?`, "Elas serão apagadas de vez, junto com o histórico.", "Excluir", async () => { for (const id of list) await deleteD(id); toast("Excluída(s)."); }); return; }
    if (a==="bnote"){ batchNote(); return; }
  }
  const card = e.target.closest(".card[data-id]"); if (card){ openDemandaPeek(card.dataset.id); return; }
  const row = e.target.closest("tr[data-open]"); if (row){ openDemandaPeek(row.dataset.open); return; }
});
function saveInline(){
  const t = $("#inl"); if (!t) return;
  const v = t.value.trim(), col = K.inlineAdd; if (!v){ t.focus(); return; }
  const linhas = v.split("\n"), titulo = linhas.shift().trim(), resto = linhas.join("\n").trim();
  createDemanda({titulo, descricao:resto, status:col});
  setTimeout(() => { const n = $("#inl"); if (n){ n.value = ""; n.focus(); } }, 0);
}
document.addEventListener("keydown", e => {
  if (e.target.id === "inl"){
    if (e.key === "Enter" && !e.shiftKey){ e.preventDefault(); saveInline(); }
    if (e.key === "Escape"){ K.inlineAdd = null; renderKanban(); }
  }
});
let dragId = null;
document.addEventListener("dragstart", e => {
  const c = e.target.closest && e.target.closest(".card[data-id]"); if (!c) return;
  dragId = c.dataset.id; c.classList.add("dragging");
  try { e.dataTransfer.setData("text/plain", dragId); e.dataTransfer.effectAllowed = "move"; } catch {}
});
document.addEventListener("dragend", () => { dragId = null; $$(".dragging,.drop").forEach(x => x.classList.remove("dragging","drop")); });
document.addEventListener("dragover", e => {
  const col = e.target.closest && e.target.closest(".col"); if (!col || !dragId) return;
  e.preventDefault(); $$(".col.drop").forEach(x => x !== col && x.classList.remove("drop")); col.classList.add("drop");
});
document.addEventListener("drop", e => {
  const col = e.target.closest && e.target.closest(".col"); if (!col || !dragId) return;
  e.preventDefault();
  const ids = S.selected.has(dragId) ? [...S.selected] : [dragId];
  if (S.selected.has(dragId)) S.selected.clear();
  ids.forEach(id => moveD(id, col.dataset.col));
});

/* ---------- modal: nova demanda ---------- */
function donoSelectHtml(id, sel){
  if (!isAdmin()) return "";
  return `<div class="section"><label class="f">Espaço de</label><select class="fld" id="${id}">${S.perfis.filter(p=>p.ativo||p.id===sel).map(p=>`<option value="${p.id}" ${p.id===sel?"selected":""}>${esc(p.nome)}${p.id===S.me.id?" (eu)":""}</option>`).join("")}</select></div>`;
}
function openNewDemanda(pre = {}){
  const ov = overlay(`<div class="mhead"><div class="mt">Nova demanda</div><button class="x" data-close>×</button></div>
    <form class="mbody" id="newForm">
      <label class="f">Título</label><input class="fld" id="nT" required placeholder="Ex.: Inclusão de dependente na Unimed" value="${esc(pre.titulo||"")}">
      <div class="section"><label class="f">Descrição (opcional)</label><textarea class="fld" id="nD" placeholder="Detalhes, contato, número do pedido…"></textarea></div>
      <div class="grid3 section">
        <div><label class="f">Quadro</label><select class="fld" id="nS">${COLS.map(c=>`<option value="${c.key}" ${c.key===firstMain()?"selected":""}>${esc(c.label)}</option>`).join("")}</select></div>
        <div><label class="f">Prazo</label><input class="fld" type="date" id="nP" value="${esc(pre.prazo||"")}"></div>
        <div><label class="f">Prioridade</label><select class="fld" id="nR">${prioOpts(pre.prioridade || "")}</select></div>
      </div>
      <div class="section"><label class="f">Cor do cartão (opcional)</label>${swatchesHtml(null, "dcor", "#8a94a6")}</div>
      ${donoSelectHtml("nO", S.space)}
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:18px"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">Cadastrar</button></div>
    </form>`, "mid");
  $("#nT").focus();
  $("#newForm").addEventListener("submit", e => {
    e.preventDefault();
    const t = $("#nT").value.trim(); if (!t) return;
    const dono = $("#nO") ? $("#nO").value : S.space;
    createDemanda({titulo:t, descricao:$("#nD").value, status:$("#nS").value, prazo:$("#nP").value||null, prioridade:$("#nR").value || "normal", cor:swValue(ov, "dcor"), dono});
    closeModal(true); toast(dono === S.space ? "Demanda cadastrada." : `Demanda cadastrada no espaço de ${perfil(dono).nome}.`);
  });
}
function batchNote(){
  const list = [...S.selected];
  overlay(`<div class="mhead"><div class="mt">Atualização em ${list.length} demanda(s)</div><button class="x" data-close>×</button></div>
    <div class="mbody"><textarea class="fld" id="bnT" placeholder="Ex.: Cobrei retorno do fornecedor por e-mail." style="min-height:90px"></textarea>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="bnOk">Registrar</button></div></div>`, "small");
  $("#bnT").focus();
  $("#bnOk").onclick = async () => {
    const v = $("#bnT").value.trim(); if (!v) return;
    closeModal(true); S.selected.clear();
    for (const id of list) await addNoteD(id, v);
    toast("Atualização registrada."); renderAll();
  };
}

/* ---------- modal: detalhe ---------- */
function pillsHtml(it){
  return COLS.map(c => `<button class="pill ${it.status===c.key?"on":""}" data-move="${c.key}"><span class="dot" style="background:${c.color}"></span>${esc(c.label)}</button>`).join("")
    + `<button class="pill fin ${it.status===FIN?"on":""}" data-move="${FIN}">✓ Finalizado</button>`;
}
function datesHtml(it){
  return `<div><b>Cadastro</b>${fmt(it.criado_em)}</div><div><b>Última modificação</b>${fmt(it.atualizado_em)}</div>
    <div><b>Finalização</b>${it.finalizado_em?fmt(it.finalizado_em):"—"}</div>
    ${it.finalizado_em?`<div><b>Duração</b>${dur(it.criado_em,it.finalizado_em)}</div>`:`<div><b>Em aberto</b>${dur(it.criado_em,Date.now())}</div>`}`;
}
const TL_TIPO = {criado:"Cadastro",status:"Mudança de status",final:"Finalização",nota:"Atualização",edicao:"Edição",check:"Checklist"};
function timelineHtml(it){
  const ord = [...(it.historico||[])].sort((a,z) => z.em-a.em);
  const upd = ord.filter(x => x.tipo === "nota"), ed = ord.filter(x => x.tipo !== "nota");
  // se a atualização em edição estiver escondida no "ver mais", abre a lista
  if (K.editingNote !== null && upd.findIndex(x => x.em === K.editingNote) >= TL_N) TLM.dupd = true;
  const li = x => {
    const por = x.por ? ` · por ${esc(x.por)}` : "";
    const editado = x.editadoEm ? ` · <i>editada em ${fmt(x.editadoEm)}</i>` : "";
    if (x.tipo==="nota" && K.editingNote===x.em){
      return `<li class="nota"><div class="tl-when">${fmt(x.em)} · Atualização</div>
        <textarea class="fld" id="neT" rows="5" style="margin-top:4px">${esc(x.texto)}</textarea>
        <div style="display:flex;gap:6px;margin-top:6px"><button class="btn primary sm" data-nsave="${x.em}">Salvar</button><button class="btn ghost sm" data-ncancel>Cancelar</button></div></li>`;
    }
    const acts = x.tipo==="nota" ? ` <span class="nacts"><button class="lnk" data-nedit="${x.em}">editar</button> · <button class="lnk del" data-ndel="${x.em}">excluir</button></span>` : "";
    return `<li class="${x.tipo}"><div class="tl-when">${fmt(x.em)}${x.tipo === "nota" ? "" : " · " + (TL_TIPO[x.tipo]||"")}${por}${editado}${acts}</div>${tlTexto(x.texto)}</li>`;
  };
  return `<div class="section"><h3>💬 Atualizações${upd.length ? ` <small class="note">(${upd.length})</small>` : ""}</h3>${tlLista("dupd", upd, li, "Nenhuma atualização registrada ainda.")}</div>
    <div class="section"><h3>🕓 Histórico de edições${ed.length ? ` <small class="note">(${ed.length})</small>` : ""}</h3>${tlLista("ded", ed, li, "Nenhuma edição registrada.")}</div>`;
}
function checklistHtml(it){
  const cl = it.checklist||[], done = cl.filter(c=>c.feito).length, pct = cl.length ? Math.round(done*100/cl.length) : 0;
  const oc = ckOculto() && done > 0;
  return `${cl.length?`<div class="ckprog"><div class="ckbar"><span style="width:${pct}%"></span></div><span>${done} de ${cl.length} concluído(s)</span>${done ? `<button type="button" class="lnk cktog" data-cktog>${oc ? `👁 Mostrar concluídos (${done})` : "🙈 Ocultar concluídos"}</button>` : ""}</div>`:""}
    <ul class="cklist">${cl.map((c,i) => `<li class="${c.feito?"done":""}" ${oc && c.feito ? "hidden" : ""}>
      <input type="checkbox" data-ck="${c.id}" ${c.feito?"checked":""}>
      <input class="ckt" data-ckt="${c.id}" value="${esc(c.texto)}" title="${c.feitoEm?"Concluído em "+fmt(c.feitoEm):"Clique para editar"}">
      ${c.feitoEm?`<span class="ckwhen">${fmtD(c.feitoEm)}</span>`:`<label class="ckdl ${c.prazo && c.prazo < todayYmd() ? "late" : ""}" title="Prazo do passo (aparece na agenda)">⏰<input type="date" data-ckd="${c.id}" value="${esc(c.prazo||"")}"></label>`}
      ${respBtn(c, "data-ckresp")}
      <button class="ckb" data-ckmv="${c.id}|-1" title="Subir" ${i===0?"disabled":""}>↑</button>
      <button class="ckb" data-ckmv="${c.id}|1" title="Descer" ${i===cl.length-1?"disabled":""}>↓</button>
      <button class="ckb del" data-ckdel="${c.id}" title="Remover passo">×</button>${respPainel(c, "data-ckr")}</li>`).join("")}</ul>
    <div class="upd" style="margin-top:6px"><input class="fld" id="ckNew" placeholder="Adicionar passo… (Enter)"><button class="btn sm" data-ckadd style="white-space:nowrap">＋ Passo</button></div>`;
}
function footHtml(it){
  const others = isAdmin() ? S.perfis.filter(p => p.id !== it.dono && p.ativo) : [];
  return `${demandaDeOutro(it) ? "" : `<button class="btn danger" data-del>Excluir</button>`}
    <button class="btn" data-agendar title="Criar uma missão na agenda ligada a esta demanda">📅 Agendar</button>
    ${others.length ? `<select class="fld" id="dTransf" style="width:auto"><option value="">Passar para…</option>${others.map(p=>`<option value="${p.id}">${esc(p.nome)}</option>`).join("")}</select>` : ""}
    <div class="spacer"></div>
    <button class="btn" data-close>Fechar</button>
    <button class="btn primary hidden" id="dSave">Salvar alterações</button>
    ${it.status!==FIN?`<button class="btn ok" data-move="${FIN}">✓ Finalizar</button>`:`<button class="btn" data-move="${firstMain()}">↺ Reabrir</button>`}`;
}
function openDemanda(id){
  const it = getD(id); if (!it) return;
  K.openId = id; K.dirty = false; K.editingNote = null;
  const ov = overlay(`<div class="mhead"><input class="title" id="dT" value="${esc(it.titulo)}"><button class="x" data-close>×</button></div>
  <div class="mbody">
    <div class="statuspills" id="pills">${pillsHtml(it)}</div>
    <label class="f">Descrição</label>
    <textarea class="fld" id="dD" placeholder="Sem descrição">${esc(it.descricao||"")}</textarea>
    <div class="grid2" style="margin-top:12px">
      <div><label class="f">Prazo</label><input class="fld" type="date" id="dP" value="${esc(it.prazo||"")}"></div>
      <div><label class="f">Prioridade</label><select class="fld" id="dR">${prioOpts(it.prioridade)}</select></div>
    </div>
    <div class="section"><label class="f">Cor do cartão</label><div id="dCor">${swatchesHtml(it.cor||null, "dcor", "#8a94a6")}</div></div>
    <div class="dates" id="dates">${datesHtml(it)}</div>
    <div class="section"><h3>✅ Checklist / passo a passo</h3><div id="ck">${checklistHtml(it)}</div></div>
    <div class="section"><h3>📎 Anexos</h3>${anexosHtml("d", it.id)}</div>
    ${compartDHtml(it)}
    <div class="section"><h3>💬 Nova atualização / andamento</h3>
      <div class="upd big"><textarea class="fld" id="dN" rows="4" placeholder="O que aconteceu? Escreva com detalhes, como uma observação. (Ctrl+Enter para registrar)"></textarea><button class="btn primary" id="dNok">Registrar atualização</button></div></div>
    <div id="tl">${timelineHtml(it)}</div>
  </div>
  <div class="mfoot" id="mfoot">${footHtml(it)}</div>`, "", {
    dirty: () => K.dirty,
    onClose: () => { K.openId = null; K.dirty = false; K.editingNote = null; },
  });
  wireDemandaFoot();
  const cur = () => getD(K.openId);
  const tl = () => { const t = $("#tl"); if (t && cur()) t.innerHTML = timelineHtml(cur()); };
  const ck = (f) => { const c = $("#ck"); if (c && cur()){ c.innerHTML = checklistHtml(cur()); if (f) $("#ckNew").focus(); } };
  const ckAdd = () => { const v = $("#ckNew").value.trim(); if (!v) return; updateD(K.openId, it => { it.checklist.push({id:uuid(), texto:v, feito:false, em:Date.now(), feitoEm:null}); it.historico.push(actorTag({tipo:"check", em:Date.now(), texto:`Passo adicionado: ${v}`})); }); ck(true); tl(); };

  ov.addEventListener("click", e => {
    const t = e.target;
    if (t.closest("#dCor [data-sw]")){ K.dirty = true; $("#dSave").classList.remove("hidden"); return; }
    if (t.closest("[data-ckadd]")){ ckAdd(); return; }
    const dl = t.closest(".ckdl"); if (dl && t.tagName !== "INPUT"){ try { dl.querySelector("input").showPicker(); } catch {} return; }
    if (t.matches && t.matches("[data-ckd]")){ try { t.showPicker(); } catch {} }
    const c1 = t.closest("[data-ck]");
    if (c1){ const cid = c1.dataset.ck, feito = c1.checked, item = (cur().checklist||[]).find(c=>c.id===cid); if (!item) return;
      updateD(K.openId, it => { const c = it.checklist.find(x=>x.id===cid); c.feito = feito; c.feitoEm = feito ? Date.now() : null;
        it.historico.push(actorTag({tipo:"check", em:Date.now(), texto:(feito?"Passo concluído: ":"Passo reaberto: ")+item.texto})); });
      ck(); tl(); return; }
    const rb = t.closest("[data-ckresp]"); if (rb){ RESP.aberto = RESP.aberto === rb.dataset.ckresp ? null : rb.dataset.ckresp; ck(); return; }
    const rr = t.closest("[data-ckr]"); if (rr){ const [cid, uid] = rr.dataset.ckr.split("|"); const marcar = rr.checked;
      updateD(K.openId, it => { const c = it.checklist.find(x=>x.id===cid); if (!c) return false; const r = new Set(c.resp || []); marcar ? r.add(uid) : r.delete(uid); c.resp = [...r];
        it.historico.push(actorTag({tipo:"check", em:Date.now(), texto: marcar ? `Passo "${c.texto}" atribuído a ${nomeDe(uid)}` : `${nomeDe(uid)} saiu do passo "${c.texto}"`})); });
      ck(); tl(); return; }
    const c2 = t.closest("[data-ckdel]"); if (c2){ const cid = c2.dataset.ckdel; updateD(K.openId, it => { const c = it.checklist.find(x=>x.id===cid); it.checklist = it.checklist.filter(x=>x.id!==cid); if (c) it.historico.push(actorTag({tipo:"check", em:Date.now(), texto:`Passo excluído: ${c.texto}`})); }); ck(); tl(); return; }
    const c3 = t.closest("[data-ckmv]"); if (c3){ const [cid,dir] = c3.dataset.ckmv.split("|"); updateD(K.openId, it => { const cl = it.checklist, i = cl.findIndex(x=>x.id===cid), j = i+(+dir); if (i<0||j<0||j>=cl.length) return false; [cl[i],cl[j]] = [cl[j],cl[i]]; }); ck(); return; }
    const ne = t.closest("[data-nedit]"); if (ne){ K.editingNote = +ne.dataset.nedit; tl(); const x = $("#neT"); x.focus(); x.setSelectionRange(x.value.length, x.value.length); return; }
    if (t.closest("[data-ncancel]")){ K.editingNote = null; tl(); return; }
    const ns = t.closest("[data-nsave]");
    if (ns){ const v = $("#neT").value.trim(); if (!v){ toast("A atualização não pode ficar vazia."); return; }
      const em = +ns.dataset.nsave; K.editingNote = null;
      updateD(K.openId, it => { const n = it.historico.find(h=>h.tipo==="nota"&&h.em===em); if (!n || n.texto===v) return false; n.texto = v; n.editadoEm = Date.now(); });
      tl(); toast("Atualização editada."); return; }
    const nd = t.closest("[data-ndel]");
    if (nd){ const em = +nd.dataset.ndel, id = K.openId;
      confirmBox("Excluir esta atualização?", "Ela sai do histórico (fica registrado que foi excluída).", "Excluir", () => {
        updateD(id, it => { const n = it.historico.find(h=>h.tipo==="nota"&&h.em===em); if (!n) return false;
          it.historico = it.historico.filter(h=>h!==n);
          it.historico.push(actorTag({tipo:"edicao", em:Date.now(), texto:`Atualização de ${fmt(em)} excluída: "${n.texto.length>80?n.texto.slice(0,80)+"…":n.texto}"`})); });
        tl(); toast("Atualização excluída."); });
      return; }
    const m = t.closest("[data-move]");
    if (m){ const to = m.dataset.move; if (!cur() || cur().status===to) return;
      moveD(K.openId, to);
      if (to===FIN){ toast("Demanda finalizada — está em Finalizadas."); closeModal(true); }
      else { toast(`Movida para "${colLabel(to)}".`); refreshDemandaModal(); }
    }
  });
  ov.addEventListener("keydown", e => {
    if (e.target.id==="ckNew" && e.key==="Enter"){ e.preventDefault(); ckAdd(); }
    if (e.target.dataset && e.target.dataset.ckt!==undefined && e.key==="Enter"){ e.preventDefault(); e.target.blur(); }
    if (e.target.id==="dT" && e.key==="Enter"){ e.preventDefault(); saveDemandaEdits(); }
    if (e.target.id==="dN" && e.key==="Enter" && (e.ctrlKey||e.metaKey)){ e.preventDefault(); $("#dNok").click(); }
  });
  ov.addEventListener("change", e => {
    const did = e.target.dataset && e.target.dataset.ckd;
    if (did !== undefined){ const v = e.target.value || null;
      const item = (cur().checklist||[]).find(x=>x.id===did);
      updateD(K.openId, it => { const c = it.checklist.find(x=>x.id===did); if (!c || (c.prazo||null)===v) return false; c.prazo = v;
        it.historico.push(actorTag({tipo:"check", em:Date.now(), texto: v ? `Prazo do passo "${c.texto}": ${fmtYmd(v,{day:"2-digit",month:"2-digit",year:"numeric"})}` : `Prazo removido do passo "${c.texto}"`})); });
      ck(); tl(); toast(v ? "Prazo do passo definido — já aparece na agenda." : "Prazo do passo removido."); return; }
    const cid = e.target.dataset && e.target.dataset.ckt; if (cid===undefined) return;
    const v = e.target.value.trim(); if (!v){ ck(); return; }
    updateD(K.openId, it => { const c = it.checklist.find(x=>x.id===cid); if (!c || c.texto===v) return false; it.historico.push(actorTag({tipo:"check", em:Date.now(), texto:`Passo renomeado: "${c.texto}" → "${v}"`})); c.texto = v; });
  });
  $("#dCor").addEventListener("input", () => { K.dirty = true; $("#dSave").classList.remove("hidden"); });
  ["#dT","#dD","#dP","#dR"].forEach(s => $(s).addEventListener("input", () => { K.dirty = true; $("#dSave").classList.remove("hidden"); }));
  $("#dNok").onclick = () => { const v = $("#dN").value.trim(); if (!v) return; addNoteD(K.openId, v); $("#dN").value = ""; tl(); refreshDemandaModal(); toast("Atualização registrada."); };
}
function wireDemandaFoot(){
  $$("#mfoot [data-close]").forEach(b => b.onclick = () => closeModal());
  const del = $("#mfoot [data-del]");
  if (del) del.onclick = () => { const id = K.openId, it = getD(id);
    confirmBox("Excluir esta demanda?", `"${it.titulo}" será apagada de vez, junto com o histórico.`, "Excluir", async () => { closeModal(true); await deleteD(id); toast("Demanda excluída."); }); };
  const ag = $("#mfoot [data-agendar]");
  if (ag) ag.onclick = () => { const it = getD(K.openId); closeModal(true); openEvento(null, {tipo:"missao", titulo:it.titulo, data:it.prazo||todayYmd(), dono:it.dono}); };
  const tr = $("#dTransf");
  if (tr) tr.onchange = e => { const to = e.target.value; if (!to) return; const id = K.openId, p = perfil(to);
    confirmBox(`Passar para ${p.nome}?`, "A demanda sai deste espaço e vai para o kanban dessa pessoa, com todo o histórico.", "Passar", async () => { closeModal(true); await transferD(id, to); toast(`Passada para ${p.nome}.`); }, "ok");
    e.target.value = ""; };
  const save = $("#dSave"); if (save){ save.classList.toggle("hidden", !K.dirty); save.onclick = saveDemandaEdits; }
}
function saveDemandaEdits(){
  const t = $("#dT").value.trim(); if (!t){ toast("O título não pode ficar vazio."); return; }
  const cur = getD(K.openId), pr = $("#dR").value;
  editD(K.openId, {titulo:t, descricao:$("#dD").value.trim(), prazo:$("#dP").value||null, prioridade: prioKey(cur.prioridade) === pr ? cur.prioridade : (pr || "normal"), cor:swValue($("#ov"), "dcor")});
  K.dirty = false; $("#dSave").classList.add("hidden"); toast("Alterações salvas.");
}
function refreshDemandaModal(){
  const it = getD(K.openId); if (!it){ closeModal(true); return; }
  const set = (sel, html) => { const el = $(sel); if (el) el.innerHTML = html; };
  set("#pills", pillsHtml(it)); set("#dates", datesHtml(it));
  if (K.editingNote === null) set("#tl", timelineHtml(it));
  const ck = $("#ck"); if (ck && !ck.contains(document.activeElement)) ck.innerHTML = checklistHtml(it);
  const f = $("#mfoot"); if (f){ f.innerHTML = footHtml(it); wireDemandaFoot(); }
  if (!K.dirty){
    const sv = (s,v) => { const el = $(s); if (el && document.activeElement !== el) el.value = v; };
    sv("#dT", it.titulo); sv("#dD", it.descricao||""); sv("#dP", it.prazo||""); sv("#dR", prioKey(it.prioridade)); const dc = $("#dCor"); if (dc) dc.innerHTML = swatchesHtml(it.cor||null, "dcor", "#8a94a6");
  }
}

/* ---------- editor de quadros (admin) ---------- */
function openColsEditor(){
  let list = COLS.map(c => ({...c}));
  const counts = {}; S.demandas.forEach(d => counts[d.status] = (counts[d.status] || 0) + 1);
  const draw = () => {
    $("#colList").innerHTML = list.map((c, i) => `<div class="colrow" data-i="${i}">
      <input type="color" value="${c.color}" data-cf="color" title="Cor do quadro">
      <input class="fld" value="${esc(c.label)}" data-cf="label" placeholder="Nome do quadro">
      <select class="fld" data-cf="lado"><option value="principal" ${c.lado!=="lateral"&&!c.junto?"selected":""}>Área principal</option><option value="junto" ${c.lado!=="lateral"&&c.junto?"selected":""}>Embaixo do quadro acima</option><option value="lateral" ${c.lado==="lateral"?"selected":""}>Coluna lateral</option></select>
      <div class="acts"><button class="ckb" data-cm="-1" ${i===0?"disabled":""} title="Subir">↑</button><button class="ckb" data-cm="1" ${i===list.length-1?"disabled":""} title="Descer">↓</button>
      <button class="ckb del" data-cdel title="Excluir quadro${counts[c.key]?` (tem ${counts[c.key]} demanda(s))`:""}">×</button></div></div>`).join("");
  };
  const ov = overlay(`<div class="mhead"><div class="mt">⚙ Meus quadros do kanban</div><button class="x" data-close>×</button></div>
    <div class="mbody">
      <p class="note" style="margin:0 0 10px">Monte o seu kanban do seu jeito: crie, renomeie, mude a cor, a ordem e onde cada quadro aparece. Isso vale só para você e não muda o kanban das outras pessoas. "Embaixo do quadro acima" coloca o quadro debaixo do anterior, na mesma coluna. "Coluna lateral" empilha o quadro na primeira coluna (como Ideias, Rascunhos e Stand by). No quadro, você também pode arrastar o título (⠿) para os lados, para cima ou para baixo.</p>
      <div id="colList"></div>
      <button class="btn sm" id="colAdd" style="margin-top:10px">＋ Novo quadro</button>
      ${isAdmin() ? `<label class="chk" style="margin-top:14px"><input type="checkbox" id="colDef"> Usar também como modelo padrão para quem ainda não personalizou</label>` : ""}
      ${prefs().colunas ? `<div style="margin-top:10px"><button class="btn sm ghost" id="colReset">Voltar ao modelo padrão da equipe</button></div>` : ""}
      <div class="err" id="colErr" style="margin-top:10px"></div>
    </div>
    <div class="mfoot"><span class="note">"Finalizado" é fixo e fica na aba Finalizadas.</span><div class="spacer"></div><button class="btn" data-close>Cancelar</button><button class="btn primary" id="colSave">Salvar quadros</button></div>`, "mid", { dirty: () => true });
  draw();

  ov.addEventListener("input", e => { const f = e.target.dataset.cf; if (!f || f === "lado") return; const i = +e.target.closest("[data-i]").dataset.i; list[i][f] = e.target.value; });
  ov.addEventListener("change", e => { const f = e.target.dataset.cf; if (!f) return; const i = +e.target.closest("[data-i]").dataset.i;
    if (f === "lado"){ const v = e.target.value; list[i].lado = v === "lateral" ? "lateral" : "principal"; list[i].junto = v === "junto"; return; }
    list[i][f] = e.target.value; });
  ov.addEventListener("click", e => {
    const row = e.target.closest("[data-i]"); const i = row ? +row.dataset.i : -1;
    const mv = e.target.closest("[data-cm]");
    if (mv){ const j = i + (+mv.dataset.cm); if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; draw(); return; }
    if (e.target.closest("[data-cdel]")){
      const c = list[i], n = counts[c.key] || 0;
      if (n){ $("#colErr").textContent = `"${c.label}" tem ${n} demanda(s). Mova essas demandas para outro quadro antes de excluir.`; return; }
      if (list.length <= 1){ $("#colErr").textContent = "Precisa existir pelo menos um quadro."; return; }
      list.splice(i, 1); draw(); return;
    }
  });
  $("#colAdd").onclick = () => { list.push({ key: "q_" + Math.random().toString(36).slice(2, 8), label: "Novo quadro", color: CORES[list.length % CORES.length], lado: "principal" }); draw();
    const ins = $$("#colList [data-cf=label]"); const last = ins[ins.length-1]; last.focus(); last.select(); };
  const rs = $("#colReset"); if (rs) rs.onclick = async () => { const p = prefs(); delete p.colunas; await savePrefs(p); applySpaceCols(); closeModal(true); renderAll(); toast("Voltou ao modelo padrão."); };
  $("#colSave").onclick = async () => {
    const err = $("#colErr"); err.textContent = "";
    list.forEach(c => c.label = (c.label||"").trim());
    if (list.some(c => !c.label)){ err.textContent = "Todo quadro precisa de um nome."; return; }
    if (!list.some(c => c.lado !== "lateral")){ err.textContent = "Deixe pelo menos um quadro na área principal."; return; }
    $("#colSave").disabled = true;
    try {
      const p = prefs(); p.colunas = list; await savePrefs(p);
      if ($("#colDef") && $("#colDef").checked){ await API.setConfig("colunas", list); S.globalCols = list; }
      applySpaceCols(); closeModal(true); renderAll(); toast("Seus quadros foram atualizados.");
    }
    catch(ex){ err.textContent = errMsg(ex); $("#colSave").disabled = false; }
  };
}

/* ---------- parados / sem atualização ---------- */
const ST = { min: 7, extras: false, scope: "space" };
const STALE_BUCKETS = [[7,13,"7 a 13 dias"],[14,29,"14 a 29 dias"],[30,59,"30 a 59 dias"],[60,1e9,"60 dias ou mais"]];
const lastAct = d => Math.max(d.atualizado_em || 0, ...((d.historico||[]).map(h => h.editadoEm || h.em || 0)));
const idleDays = d => Math.floor((Date.now() - lastAct(d)) / dayMs);
function staleList(list, min, extras){
  return (list || []).filter(d => d.status !== FIN && (extras || !["ideias","rascunhos","standby"].includes(d.status)) && idleDays(d) >= min && matchesSearch(d));
}
async function renderParados(){
  const v = $("#v-parados");
  const team = ST.scope === "team" && isAdmin();
  if (team && !S.all){ v.innerHTML = `<div class="empty" style="padding:40px"><div class="spinner" style="margin:auto"></div></div>`; try { await loadAll(); } catch(e){ v.innerHTML = `<div class="empty">Erro: ${esc(errMsg(e))}</div>`; return; } }
  const src = team ? S.all.demandas : S.demandas;
  const list = staleList(src, ST.min, ST.extras).sort((a,b) => lastAct(a) - lastAct(b));
  const buckets = STALE_BUCKETS.filter(b => b[1] >= ST.min);
  const col = b => { const items = list.filter(d => { const n = idleDays(d); return n >= Math.max(b[0], ST.min) && n <= b[1]; });
    return `<section class="col"><div class="colhead"><span class="dot" style="background:${b[0]>=60?"var(--danger)":b[0]>=30?"#ea580c":b[0]>=14?"var(--warn)":"#8a94a6"}"></span>${b[2]}<span class="count">${items.length}</span></div>
      <div class="cards">${items.map(staleCard).join("") || `<div class="empty">Nada aqui. 👏</div>`}</div></section>`; };
  v.innerHTML = `<div class="kbar" style="padding:0 0 4px">
      <h2 style="margin:0;font-size:18px">⏳ Parados</h2>
      <span class="note">Sem nenhuma atualização há pelo menos</span>
      <div class="seg" id="stMin">${[7,14,30,60].map(n => `<button data-stmin="${n}" class="${ST.min===n?"on":""}">${n === 30 ? "1 mês" : n === 60 ? "2 meses" : n + " dias"}</button>`).join("")}</div>
      ${isAdmin() ? `<select class="fld" id="stScope" style="width:auto"><option value="space" ${!team?"selected":""}>${isOwnSpace() ? "Meu espaço" : "Espaço de " + esc(spaceName())}</option><option value="team" ${team?"selected":""}>Toda a equipe</option></select>` : ""}
      <label class="chk"><input type="checkbox" id="stExtras" ${ST.extras?"checked":""}> Incluir Ideias, Rascunhos e Stand by</label>
    </div>
    <p class="note" style="margin:0 0 12px">Conta qualquer movimento: atualização, mudança de quadro, edição ou passo do checklist. Abra o cartão e registre um andamento para ele sair daqui.</p>
    <div class="board" style="grid-template-columns:repeat(${buckets.length},minmax(240px,1fr))">${buckets.map(col).join("")}</div>`;
  $$("#stMin [data-stmin]").forEach(b => b.onclick = () => { ST.min = +b.dataset.stmin; renderAll(); });
  const sc = $("#stScope"); if (sc) sc.onchange = e => { ST.scope = e.target.value; if (ST.scope === "team") S.all = null; renderParados(); };
  $("#stExtras").onchange = e => { ST.extras = e.target.checked; renderAll(); };
}
function staleCard(d){
  const n = idleDays(d), c = COLS.find(x => x.key === d.status) || { label: colLabel(d.status), color: "#8a94a6" };
  const notes = (d.historico||[]).filter(h => h.tipo === "nota"), last = notes[notes.length-1];
  const own = ST.scope === "team" && isAdmin() ? pessoa(d.dono) : null;
  return `<article class="card" data-stale="${d.id}" data-dono="${d.dono}"><div class="cbody">
    <div class="ctitle">${esc(d.titulo)}</div>
    <div class="cmeta">
      <span class="tag ${n>=30?"late":n>=14?"soon":""}">⏳ parado há ${n} dias</span>
      <span class="tag"><span class="dot" style="background:${c.color};display:inline-block;margin-right:4px"></span>${esc(c.label)}</span>
      ${prioTag(d.prioridade)}${prazoTag(d.prazo, d.status)}
      ${own ? `<span class="tag" style="background:${own.cor}22;color:${own.cor}">👤 ${esc(own.nome)}</span>` : ""}
    </div>
    <div class="lastupd">${last ? `<b>Última atualização ${fmtD(last.em)}:</b> ${esc(last.texto)}` : `<b>Sem atualizações registradas</b> · cadastrada em ${fmtD(d.criado_em)}`}</div>
  </div></article>`;
}
document.addEventListener("click", async e => {
  if (S.view !== "parados") return;
  const c = e.target.closest("[data-stale]"); if (!c) return;
  e.stopPropagation();
  const id = c.dataset.stale, dono = c.dataset.dono;
  if (dono !== S.space){ await setSpace(dono); }
  openDemandaPeek(id);
}, true);

/* ---------- visualização rápida (estilo Google Agenda) ---------- */
function openDemandaPeek(id){
  const it = getD(id); if (!it) return;
  const c = COLS.find(x => x.key === it.status) || { label: colLabel(it.status), color: "#8a94a6" };
  const cl = it.checklist || [], pend = cl.filter(x => !x.feito);
  const notes = (it.historico||[]).filter(h => h.tipo === "nota").slice(-3).reverse();
  const ov = overlay(`<div class="peek-bar" style="background:${it.cor || c.color}"></div>
    <div class="mhead" style="align-items:center"><div class="mt">${esc(it.titulo)}</div>
      <button class="x" data-pk="edit" title="Abrir para editar">✏️</button>${demandaDeOutro(it) ? "" : `<button class="x" data-pk="del" title="Excluir">🗑</button>`}<button class="x" data-close title="Fechar">×</button></div>
    <div class="mbody">
      <div class="cmeta" style="margin:0 0 12px">
        <span class="tag"><span class="dot" style="background:${c.color};display:inline-block;margin-right:4px"></span>${esc(c.label)}</span>
        ${prioTag(it.prioridade, true)}${compartBadge(it)}
        ${prazoTag(it.prazo, it.status) || (it.prazo ? `<span class="tag">Prazo ${fmtYmd(it.prazo)}</span>` : `<span class="tag">Sem prazo</span>`)}
        <span class="tag">⏳ ${idleDays(it)} dia(s) sem movimento</span>
      </div>
      ${it.descricao ? `<div style="white-space:pre-wrap;line-height:1.5;margin-bottom:12px">${esc(it.descricao)}</div>` : ""}
      ${cl.length ? `<div class="section" style="margin-top:6px"><h3>✅ Checklist · ${cl.length - pend.length}/${cl.length}${cl.length > pend.length ? ` <button type="button" class="lnk cktog" data-cktog="${it.id}" style="font-weight:400">${ckOculto() ? `👁 Mostrar concluídos (${cl.length - pend.length})` : "🙈 Ocultar concluídos"}</button>` : ""}</h3>
        ${cl.filter(x => !(ckOculto() && x.feito)).map(x => `<label class="chk" style="display:flex;margin:4px 0"><input type="checkbox" data-pkck="${x.id}" ${x.feito?"checked":""}> <span style="${x.feito?"text-decoration:line-through;color:var(--muted)":""}">${esc(x.texto)}</span>${x.prazo && !x.feito ? `<span class="tag ${x.prazo < todayYmd() ? "late" : ""}" style="margin-left:auto">⏰ ${fmtYmd(x.prazo)}</span>` : ""}</label>`).join("")}</div>` : ""}
      <div class="section"><h3>💬 Últimas atualizações</h3>
        ${notes.length ? notes.map(n => `<div class="lastupd pkupd" style="border-top:0;padding-top:0;-webkit-line-clamp:8;white-space:pre-wrap"><span class="nacts updacts"><button type="button" data-pkne="${n.em}" data-pkid="${it.id}" title="Editar">✏️</button><button type="button" data-pknx="${n.em}" data-pkid="${it.id}" title="Excluir">🗑</button></span><b>${fmtD(n.em)}${n.por ? " · " + esc(n.por) : ""}${n.editadoEm ? " (editada)" : ""}:</b> ${esc(n.texto)}</div>`).join("") : `<p class="note" style="margin:0">Nenhuma atualização ainda.</p>`}
        <div class="upd" style="margin-top:8px"><input class="fld" id="pkNote" placeholder="Registrar andamento rápido… (Enter)"><button class="btn sm primary" data-pk="note">Registrar</button></div></div>
      <div class="section"><h3>📎 Anexos</h3>${anexosHtml("d", it.id)}</div>
      <div class="dates"><div><b>Cadastro</b>${fmt(it.criado_em)}</div><div><b>Última modificação</b>${fmt(it.atualizado_em)}</div>${it.finalizado_em ? `<div><b>Finalização</b>${fmt(it.finalizado_em)}</div>` : ""}</div>
    </div>
    <div class="mfoot"><select class="fld" id="pkMove" style="width:auto"><option value="">Mover para…</option>${COLS.filter(x => x.key !== it.status).map(x => `<option value="${x.key}">${esc(x.label)}</option>`).join("")}</select>
      <div class="spacer"></div>${it.status !== FIN ? `<button class="btn ok" data-pk="fin">✓ Finalizar</button>` : `<button class="btn" data-pk="reopen">↺ Reabrir</button>`}
      <button class="btn primary" data-pk="edit">✏️ Editar</button></div>`, "mid peek");
  ov.addEventListener("click", e => {
    const b = e.target.closest("[data-pk]"); const ck = e.target.closest("[data-pkck]");
    if (ck){ const cid = ck.dataset.pkck, feito = ck.checked, item = cl.find(x => x.id === cid);
      updateD(id, d => { const x = d.checklist.find(y => y.id === cid); x.feito = feito; x.feitoEm = feito ? Date.now() : null;
        d.historico.push(actorTag({tipo:"check", em:Date.now(), texto:(feito?"Passo concluído: ":"Passo reaberto: ") + item.texto})); });
      openDemandaPeek(id); return; }
    if (!b) return; const a = b.dataset.pk;
    if (a === "edit"){ closeModal(true); openDemanda(id); }
    if (a === "del") confirmBox("Excluir esta demanda?", `"${it.titulo}" será apagada de vez, junto com o histórico.`, "Excluir", async () => { closeModal(true); await deleteD(id); toast("Demanda excluída."); });
    if (a === "note"){ const v = $("#pkNote").value.trim(); if (!v) return; addNoteD(id, v); toast("Atualização registrada."); openDemandaPeek(id); }
    if (a === "fin"){ moveD(id, FIN); closeModal(true); toast("Demanda finalizada — está em Finalizadas."); }
    if (a === "reopen"){ moveD(id, firstMain()); openDemandaPeek(id); }
  });
  $("#pkNote").addEventListener("keydown", e => { if (e.key === "Enter"){ e.preventDefault(); ov.querySelector('[data-pk="note"]').click(); } });
  $("#pkMove").onchange = e => { const to = e.target.value; if (!to) return; moveD(id, to); toast(`Movida para "${colLabel(to)}".`); openDemandaPeek(id); };
}

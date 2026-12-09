/* ===================== ATUALIZAÇÃO 18: clonar demanda e demanda que se repete =====================
   - ⧉ Clonar: cria uma cópia da demanda (passos desmarcados) e abre para editar.
   - 🔁 Repetição: a demanda vira "modelo" de uma série. A partir da data de início, o sistema cria
     sozinho uma demanda nova a cada período (semana, mês, ano…), com o checklist padrão.
     Passos extras adicionados numa repetição ficam só naquela repetição (cada mês é uma demanda própria). */
"use strict";
const REP = { ok: null, abertoEm: null, gerando: false };
const REP_FREQ = [["semanal","Toda semana"],["quinzenal","A cada 15 dias"],["mensal","Todo mês"],["bimestral","A cada 2 meses"],["trimestral","A cada 3 meses"],["semestral","A cada 6 meses"],["anual","Todo ano"]];
const repFreqNome = f => (REP_FREQ.find(x => x[0] === f) || [f, f])[1];
const MESES_CURTOS = ["jan","fev","mar","abr","mai","jun","jul","ago","set","out","nov","dez"];

function repAvanca(ymdStr, f){
  const d = parseYmd(ymdStr);
  if (f === "semanal") return ymd(addDays(d, 7));
  if (f === "quinzenal") return ymd(addDays(d, 14));
  const meses = { mensal: 1, bimestral: 2, trimestral: 3, semestral: 6, anual: 12 }[f] || 1;
  const dia = d.getDate(), alvo = new Date(d.getFullYear(), d.getMonth() + meses, 1);
  const ult = new Date(alvo.getFullYear(), alvo.getMonth() + 1, 0).getDate();
  alvo.setDate(Math.min(dia, ult));
  return ymd(alvo);
}
function repRotulo(ymdStr, f){
  const d = parseYmd(ymdStr);
  if (f === "semanal" || f === "quinzenal") return fmtYmd(ymdStr, { day: "2-digit", month: "2-digit" });
  if (f === "anual") return String(d.getFullYear());
  return MESES_CURTOS[d.getMonth()] + "/" + d.getFullYear();
}
// id fixo por (série + data): se dois aparelhos gerarem a mesma repetição, não duplica
async function repId(serie, data){
  const h = new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode("rep|" + serie + "|" + data)));
  h[6] = (h[6] & 0x0f) | 0x50; h[8] = (h[8] & 0x3f) | 0x80;
  const x = [...h.slice(0, 16)].map(b => b.toString(16).padStart(2, "0")).join("");
  return `${x.slice(0,8)}-${x.slice(8,12)}-${x.slice(12,16)}-${x.slice(16,20)}-${x.slice(20,32)}`;
}
async function repChecaColuna(){
  if (REP.ok !== null) return REP.ok;
  try { REP.ok = await API.temColuna("demandas", "repeticao"); } catch { REP.ok = false; }
  return REP.ok;
}

/* ---------- clonar ---------- */
async function clonarDemanda(id){
  const o = getD(id); if (!o) return;
  const now = Date.now(), dono = isOwnSpace() ? S.space : S.me.id;
  const it = { id: uuid(), dono, titulo: o.titulo + " (cópia)", descricao: o.descricao || "", status: firstMain(), prioridade: o.prioridade || "normal",
    cor: o.cor || null, anexos: [], prazo: null, participantes: o.dono === dono ? [...(o.participantes || [])] : [],
    checklist: (o.checklist || []).map(c => ({ id: uuid(), texto: c.texto, feito: false, em: now, feitoEm: null, resp: c.resp || [], prazo: null })),
    criado_em: now, atualizado_em: now, finalizado_em: null, criado_por: S.me.id,
    historico: [actorTag({ tipo: "criado", em: now, texto: `Clonada de "${o.titulo}"` })] };
  if (dono === S.space) S.demandas.push(it);
  closeModal(true); renderAll();
  await persist("demandas", it);
  toast("Demanda clonada. Ajuste o que precisar.");
  if (getD(it.id)) openDemanda(it.id);
}

/* ---------- repetição: tela ---------- */
function repHtml(it){
  if (demandaDeOutro(it)) return it.repeticao && it.repeticao.de ? `<div class="section"><p class="note" style="margin:0">🔁 Esta demanda faz parte de uma repetição de ${esc(nomeDe(it.dono))}.</p></div>` : "";
  const r = it.repeticao;
  if (REP.ok === false) return "";
  if (r && r.de){
    const m = getD(r.de);
    return `<div class="section reps"><h3>🔁 Repetição</h3><p class="note" style="margin:0">Criada automaticamente pela repetição${m ? ` de <a href="#" data-repabre="${m.id}">${esc(m.titulo)}</a>` : ""} (${esc(repRotulo(r.data, r.freq || "mensal"))}).
      Passos que você adicionar aqui valem só para esta repetição.</p></div>`;
  }
  if (REP.abertoEm === it.id) return repFormHtml(it);
  if (r && r.ativo) return `<div class="section reps"><h3>🔁 Repetição</h3>
    <div class="repbox"><div><b>${esc(repFreqNome(r.freq))}</b> · próxima em <b>${fmtYmd(r.proxima, { day: "2-digit", month: "2-digit", year: "numeric" })}</b> · ${(r.checklist || []).length} passo(s) padrão
      <div class="note">Cada repetição nasce em "${esc(colLabel(r.coluna || firstMain()))}"${r.prazoDias != null && r.prazoDias !== "" ? `, com prazo de ${+r.prazoDias} dia(s)` : ""}.</div></div>
      <span class="repacts"><button type="button" class="btn sm" data-repedit="${it.id}">Editar</button><button type="button" class="btn sm ghost" data-repstop="${it.id}">Parar</button></span></div></div>`;
  return `<div class="section reps"><h3>🔁 Repetição</h3><div class="repacts" style="display:flex;gap:8px;flex-wrap:wrap">
    <button type="button" class="btn sm" data-repedit="${it.id}">🔁 Repetir esta demanda (checklist padrão todo mês…)</button></div></div>`;
}
function repFormHtml(it){
  const r = it.repeticao && it.repeticao.ativo ? it.repeticao : null;
  const hoje = new Date(), ini = r ? r.proxima : ymd(new Date(hoje.getFullYear(), hoje.getMonth() + 1, 1));
  const passos = r ? r.checklist : (it.checklist || []).map(c => ({ texto: c.texto, resp: c.resp || [] }));
  return `<div class="section reps"><h3>🔁 Repetição</h3><div class="repform" data-repform="${it.id}">
    <div class="grid2">
      <div><label class="f">Repete</label><select class="fld" id="rpF">${REP_FREQ.map(([k, l]) => `<option value="${k}" ${(r ? r.freq : "mensal") === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div><label class="f">${r ? "Próxima repetição em" : "Data de início (1ª repetição)"}</label><input class="fld" type="date" id="rpI" value="${esc(ini)}"></div>
      <div><label class="f">Nasce na coluna</label><select class="fld" id="rpC">${COLS.map(c => `<option value="${c.key}" ${(r ? r.coluna : firstMain()) === c.key ? "selected" : ""}>${esc(c.label)}</option>`).join("")}</select></div>
      <div><label class="f">Prazo de cada repetição</label><div style="display:flex;gap:6px;align-items:center"><input class="fld" type="number" min="0" max="365" id="rpP" placeholder="sem prazo" value="${r && r.prazoDias != null ? esc(String(r.prazoDias)) : ""}" style="width:110px"><span class="note">dia(s) depois de criada</span></div></div>
    </div>
    <label class="f" style="margin-top:10px">Checklist padrão (vem em toda repetição) — um passo por linha</label>
    <textarea class="fld" id="rpK" rows="6" placeholder="Ex.:&#10;Conferir extratos&#10;Lançar despesas&#10;Enviar relatório">${esc(passos.map(p => p.texto).join("\n"))}</textarea>
    <p class="note" style="margin:6px 0 0">Passos extras que você adicionar numa repetição ficam só naquele mês. Os responsáveis (👤) dos passos atuais com o mesmo texto são mantidos.</p>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px"><button type="button" class="btn sm" data-repcancel>Cancelar</button><button type="button" class="btn sm primary" data-repsave="${it.id}">${r ? "Salvar repetição" : "Ativar repetição"}</button></div>
  </div></div>`;
}
function repRedraw(id){
  const box = $("#ov .reps"); const it = getD(id);
  if (box && it){ const tmp = document.createElement("div"); tmp.innerHTML = repHtml(it); box.replaceWith(tmp.firstElementChild || document.createTextNode("")); }
}
async function repSalvar(id){
  const it = getD(id); if (!it) return;
  const freq = $("#rpF").value, ini = $("#rpI").value, col = $("#rpC").value, pz = $("#rpP").value.trim();
  if (!ini){ toast("Escolha a data de início.", true); return; }
  const antigos = [...(it.repeticao && it.repeticao.checklist || []), ...(it.checklist || [])];
  const linhas = $("#rpK").value.split("\n").map(s => s.trim()).filter(Boolean).slice(0, 80);
  const checklist = linhas.map(t => { const a = antigos.find(x => x.texto === t); return { texto: t, resp: (a && a.resp) || [] }; });
  const r = { ativo: true, freq, inicio: (it.repeticao && it.repeticao.inicio) || ini, proxima: ini, coluna: col, prazoDias: pz === "" ? null : Math.max(0, +pz || 0), checklist };
  const novo = !(it.repeticao && it.repeticao.ativo);
  updateD(id, x => { x.repeticao = r; x.historico.push(actorTag({ tipo: "edicao", em: Date.now(), texto: (novo ? "Repetição ativada: " : "Repetição alterada: ") + repFreqNome(freq) + ", a partir de " + fmtYmd(ini, { day: "2-digit", month: "2-digit", year: "numeric" }) + ` (${checklist.length} passo(s) padrão)` })); });
  REP.abertoEm = null; repRedraw(id);
  toast(novo ? "Repetição ativada." : "Repetição salva.");
  setTimeout(repGerar, 800);
}
function repParar(id){
  confirmBox("Parar a repetição?", "Não serão criadas novas repetições desta demanda. As que já foram criadas continuam no kanban.", "Parar", () => {
    updateD(id, x => { x.repeticao = Object.assign({}, x.repeticao, { ativo: false }); x.historico.push(actorTag({ tipo: "edicao", em: Date.now(), texto: "Repetição encerrada" })); });
    const it = getD(id); if (it && K.openId === id) openDemanda(id); toast("Repetição encerrada.");
  }, "danger");
}

/* ---------- repetição: gerar as demandas do período ---------- */
async function repGerar(){
  if (REP.gerando || !S.me || !(await repChecaColuna())) return;
  const hoje = todayYmd();
  const series = (S.demandas || []).filter(d => d.dono === S.me.id && d.repeticao && d.repeticao.ativo && d.repeticao.proxima && d.repeticao.proxima <= hoje);
  if (!series.length) return;
  REP.gerando = true; let criadas = 0;
  try {
    for (const m of series){
      const r = clone(m.repeticao); let n = 0;
      while (r.proxima <= hoje && n < 12){
        const now = Date.now(), data = r.proxima;
        const row = { id: await repId(m.id, data), dono: m.dono, titulo: `${m.titulo} — ${repRotulo(data, r.freq)}`, descricao: m.descricao || "", status: r.coluna || firstMain(),
          prioridade: m.prioridade || "normal", cor: m.cor || null, anexos: [], prazo: r.prazoDias != null ? ymd(addDays(parseYmd(data), +r.prazoDias)) : null,
          participantes: [...(m.participantes || [])], criado_em: now, atualizado_em: now, finalizado_em: null, criado_por: S.me.id,
          checklist: (r.checklist || []).map(c => ({ id: uuid(), texto: c.texto, feito: false, em: now, feitoEm: null, resp: c.resp || [] })),
          repeticao: { de: m.id, data, freq: r.freq },
          historico: [actorTag({ tipo: "criado", em: now, texto: `Criada pela repetição (${repFreqNome(r.freq).toLowerCase()}) de "${m.titulo}"` })] };
        if (await API.insertIgnore("demandas", row)) criadas++;
        r.proxima = repAvanca(data, r.freq); n++;
      }
      await API.patch("demandas", m.id, { repeticao: r });
      m.repeticao = r;
    }
  } catch (e){ console.error(e); toast("Não foi possível criar a repetição: " + errMsg(e), true); }
  finally { REP.gerando = false; }
  if (criadas){ toast(`🔁 ${criadas} demanda(s) da repetição criada(s).`); if (isOwnSpace()) reloadSpace(false); }
}

/* ---------- encaixe nas telas existentes ---------- */
(function(){
  const _foot = window.footHtml;
  window.footHtml = function(it){
    const h = _foot(it);
    return h.replace('<div class="spacer"></div>', `<button class="btn" data-clonar title="Criar uma cópia desta demanda">⧉ Clonar</button><div class="spacer"></div>`);
  };
  const _comp = window.compartDHtml;
  window.compartDHtml = it => _comp(it) + repHtml(it);
  const _badge = window.compartBadge;
  window.compartBadge = it => _badge(it) + (it.repeticao ? (it.repeticao.de ? `<span class="tag rep" title="Criada por uma repetição">🔁</span>` : it.repeticao.ativo ? `<span class="tag rep" title="Repete: ${esc(repFreqNome(it.repeticao.freq))}">🔁 ${esc(it.repeticao.freq)}</span>` : "") : "");
})();
document.addEventListener("click", e => {
  const t = e.target;
  if (t.closest("#mfoot [data-clonar]")){ e.preventDefault(); clonarDemanda(K.openId); return; }
  const ed = t.closest("[data-repedit]"); if (ed){ e.preventDefault(); REP.abertoEm = ed.dataset.repedit; repRedraw(ed.dataset.repedit); const k = $("#rpK"); if (k) k.scrollIntoView({ block: "nearest" }); return; }
  if (t.closest("[data-repcancel]")){ e.preventDefault(); const id = REP.abertoEm; REP.abertoEm = null; repRedraw(id); return; }
  const sv = t.closest("[data-repsave]"); if (sv){ e.preventDefault(); repSalvar(sv.dataset.repsave); return; }
  const st = t.closest("[data-repstop]"); if (st){ e.preventDefault(); repParar(st.dataset.repstop); return; }
  const ab = t.closest("[data-repabre]"); if (ab){ e.preventDefault(); closeModal(true); openDemanda(ab.dataset.repabre); }
});
document.addEventListener("DOMContentLoaded", () => {
  const _reload = window.reloadSpace;
  window.reloadSpace = async function(a){ const r = await _reload(a); if (S.me && isOwnSpace()) setTimeout(repGerar, 300); return r; };
  const _open = window.openDemanda;
  window.openDemanda = function(id){ REP.abertoEm = null; return _open(id); };
  repChecaColuna();
  setInterval(() => { if (S.me && document.visibilityState === "visible") repGerar(); }, 30 * 60 * 1000);
});

/* ===================== ATUALIZAÇÃO 20: levar um compromisso/missão da agenda para o kanban =====================
   Cria uma demanda com o título, a descrição, o checklist, as atualizações e as pessoas do compromisso.
   Opcionalmente tira o compromisso da agenda. */
async function agendaParaKanban(evId){
  const ev = getE(evId); if (!ev) return;
  let part = [];
  if (ev.grupo){ try { part = (await API.rpc("grupo_participantes", { g: ev.grupo })) || []; } catch {} }
  const outros = [...new Set(part.map(p => p.dono))].filter(x => x && x !== (isOwnSpace() ? S.space : S.me.id));
  const cl = ev.checklist || [], notas = (ev.historico || []).filter(h => h.tipo === "nota");
  const prazo = (ev.tipo === "missao" && ev.data_fim) ? ev.data_fim : ev.data;
  const podeApagarTodos = !ev.grupo || ev.criado_por === S.me.id || isAdmin();
  closeModal(true);
  const ov = overlay(`<div class="mhead"><div class="mt">📋 Levar para o kanban</div><button class="x" data-close>×</button></div>
    <form class="mbody" id="a2kF">
      <p class="note" style="margin:0 0 10px">Cria uma demanda no kanban a partir de "${esc(ev.titulo)}".</p>
      <label class="f">Título da demanda</label><input class="fld" id="a2kT" value="${esc(ev.titulo)}" required>
      <div class="grid2" style="margin-top:10px">
        <div><label class="f">Coluna</label><select class="fld" id="a2kC">${COLS.filter(c => c.key !== FIN).map(c => `<option value="${c.key}" ${c.key === firstMain() ? "selected" : ""}>${esc(c.label)}</option>`).join("")}</select></div>
        <div><label class="f">Prazo</label><input class="fld" type="date" id="a2kP" value="${esc(prazo || "")}"></div>
      </div>
      <div style="margin-top:12px;display:grid;gap:6px">
        ${cl.length ? `<label class="chk"><input type="checkbox" id="a2kK" checked> Levar o checklist (${cl.length} passo(s), com responsáveis e prazos)</label>` : ""}
        ${notas.length ? `<label class="chk"><input type="checkbox" id="a2kN" checked> Levar as atualizações (${notas.length})</label>` : ""}
        ${outros.length ? `<label class="chk"><input type="checkbox" id="a2kS" checked> Compartilhar a demanda com quem está no compromisso (${outros.map(nomeDe).map(esc).join(", ")})</label>` : ""}
        <label class="chk"><input type="checkbox" id="a2kR" ${!ev.grupo ? "checked" : ""} ${podeApagarTodos ? "" : "disabled"}> Tirar da agenda${ev.grupo ? " de todos que estão no compromisso" : ""}</label>
        ${!podeApagarTodos ? `<p class="note" style="margin:0">Só quem criou o compromisso compartilhado pode tirá-lo da agenda de todos.</p>` : ""}
      </div>
      <div class="err" id="a2kE"></div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">📋 Criar demanda</button></div>
    </form>`, "mid");
  $("#a2kF").onsubmit = async e => {
    e.preventDefault();
    const titulo = $("#a2kT").value.trim(); if (!titulo){ $("#a2kE").textContent = "Coloque o título."; return; }
    const now = Date.now(), dono = isOwnSpace() ? S.space : S.me.id;
    const quando = fmtYmd(ev.data, { day: "2-digit", month: "2-digit", year: "numeric" }) + (ev.hora_inicio ? " " + hm(ev.hora_inicio) : "");
    const desc = [ev.descricao || "", ev.local ? "Local: " + ev.local : "", `Veio da agenda: ${ev.tipo === "missao" ? "missão" : "compromisso"} de ${quando}.`].filter(Boolean).join("\n");
    const it = { id: uuid(), dono, titulo, descricao: desc, status: $("#a2kC").value, prioridade: ev.prioridade || "normal", cor: null, anexos: [...(ev.anexos || [])],
      prazo: $("#a2kP").value || null, participantes: ($("#a2kS") && $("#a2kS").checked) ? outros : [],
      checklist: ($("#a2kK") && $("#a2kK").checked) ? cl.map(c => ({ id: uuid(), texto: c.texto, feito: !!c.feito, em: now, feitoEm: c.feitoEm || null, feitoPor: c.feitoPor || null, resp: c.resp || [], prazo: c.prazo || null })) : [],
      criado_em: now, atualizado_em: now, finalizado_em: null, criado_por: S.me.id,
      historico: [actorTag({ tipo: "criado", em: now, texto: `Criada a partir da agenda ("${ev.titulo}", ${quando})` }),
        ...(($("#a2kN") && $("#a2kN").checked) ? notas.map(n => Object.assign({}, n)) : [])] };
    const tirar = $("#a2kR").checked && !$("#a2kR").disabled;
    closeModal(true);
    if (dono === S.space) S.demandas.push(it);
    try { await persist("demandas", it); } catch(ex){ toast("Não foi possível criar a demanda: " + errMsg(ex), true); return; }
    if (tirar) await deleteEvento(ev);
    toast("Demanda criada no kanban." + (tirar ? " O compromisso saiu da agenda." : ""));
    setView("kanban"); renderAll();
    if (getD(it.id)) openDemanda(it.id);
  };
}
document.addEventListener("change", async e => {
  const sel = e.target.closest && e.target.closest("[data-agpeek]"); if (!sel) return;
  const ev = getE(sel.dataset.agpeek); if (!ev) return;
  ev.categoria = sel.value || null;
  try { await persist("eventos", ev); renderAgenda(); const a = agDe(ev.categoria); toast(a ? `Movido para a agenda "${a.nome}".` : "Movido para a agenda Principal."); }
  catch(ex){ toast(errMsg(ex), true); }
});
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-a2k]"); if (b){ e.preventDefault(); agendaParaKanban(b.dataset.a2k); } });
document.addEventListener("DOMContentLoaded", () => {
  const _peek = window.openEventoPeek;
  window.openEventoPeek = function(id, date){
    const r = _peek(id, date);
    const ev = getE(id), box = document.querySelector("#modalRoot .mbody");
    if (ev && box && !soLeitura() && !box.querySelector("[data-a2k]")){
      const d = document.createElement("div"); d.className = "a2kbar";
      d.innerHTML = (AGS.col && ev.dono === S.me.id && agLista().length ? `<label class="agpeek">🗓 Agenda <select class="fld" data-agpeek="${ev.id}">${agOpts(ev.categoria)}</select></label>` : "") + `<button type="button" class="btn sm" data-a2k="${ev.id}" title="Criar uma demanda no kanban com este ${ev.tipo === "missao" ? "missão" : "compromisso"}">📋 Levar para o kanban</button>`;
      box.appendChild(d);
    }
    return r;
  };
});

/* ===================== ATUALIZAÇÃO 22: aba Arquivos sem o Google conectado =====================
   Toda vez que a lista do Drive carrega (com o Google conectado), ela é salva no banco.
   Sem o Google conectado, a aba mostra essa lista salva: dá para navegar nas pastas, pesquisar e abrir. */
const FXO = { stack: [{ id: "raiz", name: "Meus arquivos" }], todos: null, comp: {}, q: "", err: "", carregando: false };
async function fxIdxSync(){
  if (!S.me || !FX.stack.length || FX.err) return;
  const pai = FX.stack.length === 1 ? "raiz" : fxCur().id, now = Date.now();
  const rows = (FX.items || []).map(f => ({ id: f.id, dono: S.me.id, pai, nome: f.name, tipo: isFolder(f) ? "pasta" : isLink(f) ? "link" : "arquivo",
    mime: f.mimeType || null, tamanho: +f.size || null, modificado: f.modifiedTime || null,
    link: isFolder(f) ? (f.webViewLink || `https://drive.google.com/drive/folders/${f.id}`) : fxOpenUrl(f), atualizado_em: now }));
  try { await API.arqSync(pai, rows); FXO.todos = null; } catch(e){ console.warn("índice de arquivos:", e); }
}
// uma vez por sessão (com o Drive conectado): salva a lista de todas as pastas, não só das que foram abertas
async function fxIdxTudo(){
  FXO.varrido = true;
  try {
    const raiz = await driveFolder(); const fila = [[raiz, "raiz"]]; let n = 0;
    while (fila.length && n < 300){
      const [id, pai] = fila.shift(); n++;
      const q = encodeURIComponent(`'${id}' in parents and trashed=false`);
      const r = await dFetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(${FFIELDS})&pageSize=1000&spaces=drive`);
      const fs = r.files || [], now = Date.now();
      const rows = fs.map(f => ({ id: f.id, dono: S.me.id, pai, nome: f.name, tipo: isFolder(f) ? "pasta" : isLink(f) ? "link" : "arquivo",
        mime: f.mimeType || null, tamanho: +f.size || null, modificado: f.modifiedTime || null,
        link: isFolder(f) ? (f.webViewLink || `https://drive.google.com/drive/folders/${f.id}`) : fxOpenUrl(f), atualizado_em: now }));
      await API.arqSync(pai, rows);
      fs.filter(isFolder).forEach(f => fila.push([f.id, f.id]));
    }
    FXO.todos = null;
  } catch(e){ console.warn("índice completo de arquivos:", e); }
}
const fxoCur = () => FXO.stack[FXO.stack.length - 1];
async function fxoCarregar(){
  FXO.carregando = true; FXO.err = "";
  try {
    if (!FXO.todos) FXO.todos = await API.arqLista(null);
    const c = fxoCur();
    if (c.comp && !FXO.comp[c.id]) FXO.comp[c.id] = await API.arqLista(c.id);
  } catch(e){ FXO.err = errMsg(e); FXO.todos = FXO.todos || []; }
  FXO.carregando = false; if (S.view === "arquivos" && !driveReady()) renderArquivos();
}
function fxoHtml(){
  const c = fxoCur(), q = FXO.q.trim().toLowerCase();
  let itens = q ? (FXO.todos || []).filter(f => f.nome.toLowerCase().includes(q) || (f.tipo === "link" && (f.link || "").toLowerCase().includes(q)))
    : c.comp ? (FXO.comp[c.id] || []) : (FXO.todos || []).filter(f => f.pai === c.id);
  itens = itens.slice().sort((a, z) => (a.tipo === "pasta" ? 0 : 1) - (z.tipo === "pasta" ? 0 : 1) || a.nome.localeCompare(z.nome, "pt-BR", { numeric: true }));
  const ic = f => f.tipo === "pasta" ? "📁" : f.tipo === "link" ? "🔗" : anxIcon({ tipo: f.mime, nome: f.nome });
  const sub = f => f.tipo === "pasta" ? "Pasta" : f.tipo === "link" ? esc(f.link || "") : [fmtSize(+f.tamanho || 0), fxDate(f.modificado)].filter(Boolean).join(" · ");
  const comp = (S.pastasComp || []).filter(x => x.dono !== S.me.id && (x.membros || []).includes(S.me.id));
  const vazio = FXO.todos && !FXO.todos.length && !c.comp;
  return `<div class="fxwrap">
    <div class="fxoff"><div><b>📁 Lista salva dos seus arquivos</b><span class="note">O Google Drive não está conectado neste aparelho. Dá para ver, pesquisar e abrir; para enviar, renomear ou excluir, conecte o Drive.</span></div>
      <button class="btn primary sm" id="fxCon">${driveOnPref() ? "🔄 Reconectar Google Drive" : "🔗 Conectar Google Drive"}</button></div>
    <div class="fxbar">
      <nav class="fxcrumbs">${q ? `<button class="on">🔎 Resultado da pesquisa</button>` : FXO.stack.map((s, i) => `${i ? `<span class="sep">›</span>` : ""}<button data-fxogo="${i}" class="${i === FXO.stack.length - 1 ? "on" : ""}">${i ? esc(s.name) : "📁 " + esc(s.name)}</button>`).join("")}</nav>
      <div class="spacer"></div>
      <div class="ksearch fxs"><span>🔎</span><input id="fxoQ" placeholder="Procurar em todos os seus arquivos…" value="${esc(FXO.q)}"></div>
    </div>
    ${FXO.err ? `<div class="banner" style="margin:10px 0">⚠ ${esc(FXO.err)}</div>` : ""}
    ${FXO.carregando && !itens.length ? `<div class="empty" style="padding:40px"><div class="spinner" style="margin:auto"></div></div>`
      : vazio ? `<div class="empty" style="padding:30px">Ainda não há lista salva.<br><span class="note">Conecte o Google Drive uma vez (neste ou em outro aparelho) e abra a aba Arquivos: a lista fica salva e passa a aparecer aqui mesmo sem conexão.</span></div>`
      : itens.length ? `<div class="fxlist">${itens.map(f => f.tipo === "pasta" && !q
          ? `<button class="fxrow fxorow" data-fxopasta="${esc(f.id)}" data-nome="${esc(f.nome)}"><span class="fxic">${ic(f)}</span><div class="fxname"><b>${esc(f.nome)}</b><span class="note">${sub(f)}</span></div><span class="btn ghost sm">›</span></button>`
          : `<a class="fxrow" href="${esc(f.link || "#")}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit"><span class="fxic">${ic(f)}</span><div class="fxname"><b>${esc(f.nome)}</b><span class="note">${sub(f)}</span></div><span class="btn ghost sm" title="Abrir">↗</span></a>`).join("")}</div>`
      : `<div class="empty" style="padding:30px">${q ? "Nada encontrado." : "Pasta vazia."}</div>`}
    <p class="note" style="margin-top:10px">Os arquivos abrem no Google Drive do navegador (é preciso estar com a conta Google logada no navegador, ou ter acesso à pasta compartilhada).</p>
    ${!q && FXO.stack.length === 1 && comp.length ? `<h5 class="nsec" style="margin-top:18px">👥 Compartilhados comigo</h5><div class="fxlist">${comp.map(x => (x.tipo || "pasta") === "pasta"
      ? `<button class="fxrow fxorow" data-fxocomp="${esc(x.id)}" data-nome="${esc(x.nome)}"><span class="fxic">📁</span><div class="fxname"><b>${esc(x.nome)}</b><span class="note">Pasta de ${esc(nomeDe(x.dono))}</span></div><span class="btn ghost sm">›</span></button>`
      : `<a class="fxrow" href="${esc(x.link)}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit"><span class="fxic">${compIcon(x)}</span><div class="fxname"><b>${esc(x.nome)}</b><span class="note">Arquivo de ${esc(nomeDe(x.dono))}</span></div><span class="btn ghost sm">↗</span></a>`).join("")}</div>` : ""}
  </div>`;
}
document.addEventListener("click", e => {
  if (S.view !== "arquivos" || driveReady()) return;
  const t = e.target;
  const g = t.closest("[data-fxogo]"); if (g){ FXO.stack = FXO.stack.slice(0, +g.dataset.fxogo + 1); renderArquivos(); return; }
  const p = t.closest("[data-fxopasta]"); if (p){ FXO.stack.push({ id: p.dataset.fxopasta, name: p.dataset.nome, comp: fxoCur().comp }); FXO.q = ""; if (fxoCur().comp) fxoCarregar(); renderArquivos(); return; }
  const c = t.closest("[data-fxocomp]"); if (c){ FXO.stack.push({ id: c.dataset.fxocomp, name: c.dataset.nome, comp: true }); fxoCarregar(); renderArquivos(); return; }
});
document.addEventListener("DOMContentLoaded", () => {
  const _load = window.fxLoad;
  window.fxLoad = async function(){ await _load(); if (driveReady()){ await fxIdxSync(); if (!FXO.varrido) fxIdxTudo(); } };
  const _render = window.renderArquivos;
  window.renderArquivos = function(){
    if (driveReady()) return _render();
    const v = $("#v-arquivos"); if (!v) return;
    if (!FXO.todos && !FXO.carregando) fxoCarregar();
    v.innerHTML = fxoHtml();
    $("#fxCon").onclick = async () => { try { await driveConnect(); FX.stack = []; toast("Google Drive conectado."); fxLoad(); } catch(ex){ toast(ex.message, true); } };
    const qi = $("#fxoQ"); if (qi) qi.oninput = () => { const pos = qi.selectionStart; FXO.q = qi.value; renderArquivos(); const n = $("#fxoQ"); n.focus(); n.setSelectionRange(pos, pos); };
  };
});

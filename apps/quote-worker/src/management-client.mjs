import { TERMS, METHODS, STAGES, total, paid, balance, status, expired, unitPrice } from './management-domain.mjs';
import { PROVINCES } from './profile-fields.mjs';

export function managementClient() {
  const root=document.querySelector('[data-management]');if(!root)return;
  const $=s=>root.querySelector(s),admin=root.dataset.role==='admin',app=$('[data-management-app]'),modal=$('[data-management-modal]');
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money=(n,c='USD')=>new Intl.NumberFormat('es-AR',{style:'currency',currency:c==='USDT'?'USD':c}).format((n||0)/100).replace('US$',c==='USDT'?'USDT ':'USD ');
  const number=n=>new Intl.NumberFormat('es-AR',{maximumFractionDigits:2}).format(n||0);
  const date=v=>v?new Intl.DateTimeFormat('es-AR',{dateStyle:'short',timeStyle:'short',hourCycle:'h23',timeZone:'America/Argentina/Buenos_Aires'}).format(new Date(v)):'A coordinar';
  const options=(list,value)=>list.map(([v,label])=>`<option value="${esc(v)}" ${v===value?'selected':''}>${esc(label)}</option>`).join('');
  const button=(label,action,primary=false,extra='')=>`<button type="button" class="button ${primary?'primary':''}" data-action="${action}" ${extra}>${label}</button>`;
  const card=(title,body,extra='')=>`<section class="card"><div class="card-head"><h2>${title}</h2>${extra}</div><div class="card-body">${body}</div></section>`;
  const badge=label=>`<span class="badge ${['Confirmada','Pagado','Entregado'].includes(label)?'green':label==='Vencida'||label==='Cancelada'?'red':'orange'}">${esc(label)}</span>`;
  const paths={clock:'M12 8v4l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',check:'m5 12 4 4L19 6',search:'m21 21-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',plus:'M12 5v14M5 12h14',inicio:'M3 10 12 3l9 7v11h-6v-7H9v7H3Z',operaciones:'M3 7l9-5 9 5v10l-9 5-9-5Zm0 0 9 5 9-5M12 12v10',clientes:'M4 21v-3a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v3M16 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0',pagos:'M3 5h17v15H3V5Zm12 5h6v6h-6z',refresh:'M20 7a9 9 0 1 0 1 8M20 2v6h-6',ajustes:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM9 2h6l1 4 4 2 2 5-3 4-2 4H8l-3-4-3-4 2-5 4-2Z'};
  const icon=n=>`<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="${paths[n]||paths.operaciones}"/></svg>`;
  const refreshButton=()=>button(icon('refresh'),'refresh',false,'aria-label="Actualizar" title="Actualizar"');
  let state={records:[],settings:{},rate:{}},products=[],clients=[],profile=null,csrf='',next=null,productNext=null,clientNext=null,busy=false,toastTimer,successTimer;
  let preview=null,stockAccepted=false,inFlight=null,selection={};
  const basketKey=`comprabox.management.selection:${root.dataset.shop}:${root.dataset.customer||'staff'}`;
  const requestKey=`${basketKey}:request`;
  try{selection=JSON.parse(localStorage.getItem(basketKey)||'{}');inFlight=JSON.parse(sessionStorage.getItem(requestKey)||'null');}catch{}
  if(!selection||typeof selection!=='object'||Array.isArray(selection))selection={};
  const saveSelection=()=>{try{localStorage.setItem(basketKey,JSON.stringify(selection));}catch{}};
  function toast(text){const el=$('[data-management-toast]');el.textContent=text;el.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{el.hidden=true;},5000);}
  const route=()=>{const [path,q='']=(location.hash.replace(/^#/,'')||'/inicio').split('?');const [page,id]=path.split('/').filter(Boolean);return {page:page||'inicio',id,query:new URLSearchParams(q)};};
  const go=path=>{if(location.hash===`#${path}`)render();else location.hash=path;};
  async function api(path,body,endpoint=root.dataset.endpoint) {
    const headers={Accept:'application/json'};
    if(admin){if(!window.shopify?.idToken)throw new Error('Abrí Comprabox desde Aplicaciones en el administrador de Shopify.');headers.Authorization=`Bearer ${await window.shopify.idToken()}`;}
    if(body)headers['Content-Type']='application/json';
    const response=await fetch(endpoint+path,{method:body?'POST':'GET',headers,credentials:'same-origin',...(body?{body:JSON.stringify({...body,...(!admin&&endpoint===root.dataset.endpoint?{csrf}: {})})}:{})});
    let data;try{data=await response.json();}catch{throw new Error('No pudimos leer la respuesta. Conservá la selección y volvé a intentar.');}
    if(!response.ok&&!['changed','stock'].includes(data.state)){const e=new Error(data.message||'No pudimos completar la acción.');e.status=response.status;throw e;}
    return data;
  }
  async function load(append=false) {
    const data=await api('/state'+(append&&next?`?before=${next}`:''));
    state={...data,records:append?[...state.records,...data.records]:data.records};next=data.nextCursor;csrf=data.csrf||csrf;
    if(!admin){const r=await api('',null,root.dataset.profile);profile=r.profile;}
    if(inFlight){
      const recovered=await api('/request?id='+inFlight.id);
      if(recovered.state==='created'){
        state.records=[recovered.record,...state.records.filter(r=>r.id!==recovered.record.id)];
        for(const l of recovered.record.lines)if(selection[l.id]===l.qty)delete selection[l.id];saveSelection();
        inFlight=null;try{sessionStorage.removeItem(requestKey);}catch{}
        toast(`Recuperamos la solicitud #${recovered.record.number}. No se creó otra operación.`);
      }else{inFlight.fingerprint=null;try{sessionStorage.setItem(requestKey,JSON.stringify(inFlight));}catch{}}
    }
  }
  async function catalog(search='',append=false) {
    const q=new URLSearchParams({q:search});if(append&&productNext)q.set('after',productNext);
    const data=await api('/catalog?'+q);products=append?[...products,...data.products]:data.products;productNext=data.nextCursor;
  }
  async function loadClients(search='',append=false) {
    const q=new URLSearchParams({q:search});if(append&&clientNext)q.set('after',clientNext);
    const data=await api('/clients?'+q);clients=append?[...clients,...data.clients]:data.clients;clientNext=data.nextCursor;
  }
  const record=id=>state.records.find(r=>r.id===id);
  function rateNotice(){return state.rate.warning?`<p class="notice">${esc(state.rate.warning)}</p>`:!state.rate.available?'<p class="notice error">No hay una tasa vigente. Podés conservar tu selección; para enviarla necesitamos actualizar el dólar o configurar el respaldo.</p>':state.rate.fallback?'<p class="notice">Se utiliza el dólar de respaldo configurado por Comprabox.</p>':'';}
  function head(title,description,actions=''){return `<header class="head"><div>${admin?'':'<p class="eyebrow">Mi cuenta</p>'}<h1 tabindex="-1">${esc(title)}</h1><p>${esc(description)}</p></div><div class="actions">${actions}</div></header>`;}
  function frame(content,page) {
    if(!admin)return `<div class="customer-main"><div class="account-crumb"><a href="/">Inicio</a><span>/</span><span>Mi cuenta</span></div><nav class="customer-nav" aria-label="Mi cuenta">${[['inicio','Inicio'],['pedidos','Mis pedidos'],['cotizar','Cotización rápida'],['perfil','Mi perfil']].map(([p,l])=>`<a href="#/${p}" ${page===p?'aria-current="page"':''}>${icon(p==='pedidos'?'operaciones':p==='perfil'?'clientes':p==='cotizar'?'plus':'inicio')}${l}</a>`).join('')}${refreshButton()}</nav><main id="management-content">${content}</main><footer class="footer">Comprabox · Precios sin impuestos. Envío y personalización se cotizan aparte.</footer></div>`;
    return `<div class="shell"><aside class="sidebar"><a class="brand" href="#/inicio"><span class="brand-mark">${icon('operaciones')}</span><span>comprabox<small>COTIZACIONES</small></span></a><div><nav class="nav" aria-label="Navegación principal">${[['inicio','Inicio'],['operaciones','Operaciones'],['clientes','Clientes'],['pagos','Pagos'],['ajustes','Ajustes']].map(([p,l])=>`<a href="#/${p}" ${page===p?'aria-current="page"':''}>${icon(p)}${l}</a>`).join('')}</nav></div><div class="sidebar-note"><strong>Todo empieza con una solicitud.</strong><p class="muted">Revisá, cotizá y acompañá cada pedido hasta su entrega.</p></div><div class="operator"><span class="avatar">CB</span><div>Equipo Comprabox<small>Administración</small></div></div></aside><div class="workspace"><header class="topbar"><form data-form="search">${icon('search')}<input name="q" type="search" placeholder="Buscar una operación o cliente…" aria-label="Buscar operaciones"></form><span class="muted">${date(new Date().toISOString())}</span>${refreshButton()}<span class="avatar">CB</span></header><main class="main" id="management-content">${content}<footer class="footer">Comprabox · Gestión simple, de principio a fin.</footer></main></div></div>`;
  }
  const productLabel=l=>`<div class="product">${l.image?`<img src="${esc(l.image)}" alt="" loading="lazy">`:''}<div><strong>${esc(l.title||l.name)}</strong><small>${esc(l.variant||'')} ${esc(l.sku||'')}</small></div></div>`;
  function table(records) {
    if(!records.length)return '<div class="empty">No hay operaciones para mostrar.</div>';
    return `<div class="table-wrap"><table><thead><tr><th>Operación</th>${admin?'<th>Cliente</th>':''}<th>Productos</th><th>Importe USD</th><th>Estado</th><th>Acción</th></tr></thead><tbody>${records.map(r=>`<tr><td><a href="#/operaciones/${r.id}"><strong>#${r.number}</strong></a><small>${date(r.created)}</small></td>${admin?`<td>${esc(r.contact.company||r.contact.name)}<small>${esc(r.contact.company?r.contact.name:r.contact.email)}</small></td>`:''}<td>${r.lines.reduce((s,l)=>s+l.qty,0)} unidades<small>${r.lines.length} variantes</small></td><td class="num">${money(r.snapshot?.usd??total(r))}<small>${r.snapshot?money(r.snapshot.ars,'ARS')+' ARS':'Estimado'}</small></td><td>${badge(admin?status(r):r.status)}<small>${r.stage}</small></td><td><a class="button" href="#/operaciones/${r.id}">Ver detalle</a></td></tr>`).join('')}</tbody></table></div>`;
  }
  function customerCards(records){
    if(!records.length)return '<div class="card empty">No hay solicitudes para este filtro.</div>';
    return `<div class="order-grid">${records.map(r=>`<article class="card quote-card"><div class="order-card-head"><div><h2><a href="#/operaciones/${r.id}">${r.snapshot?'Presupuesto':'Solicitud'} #${r.number}</a></h2><p class="muted">${date(r.created)}</p></div>${badge(r.status)}</div><div class="order-products"><div class="thumb-stack">${r.lines.slice(0,2).map(l=>l.image?`<img src="${esc(l.image)}" alt="" loading="lazy">`:`<span class="product-placeholder">${icon('operaciones')}</span>`).join('')}</div><div><strong>${esc(r.lines[0]?.title||'Productos')}${r.lines.length>1?` y ${r.lines.length-1} más`:''}</strong><p class="muted">${r.lines.reduce((n,l)=>n+l.qty,0)} unidades · ${r.lines.length} ${r.lines.length===1?'producto':'productos'}</p></div></div><p class="price">${money(r.snapshot?.usd??total(r))}</p><p class="order-ars">${r.snapshot?money(r.snapshot.ars,'ARS')+' ARS · Importe cotizado':'Importe estimado · Pendiente de revisión'}</p><div class="order-card-bottom"><div class="order-caption">${r.snapshot?`${r.canRequote?'Venció':'Vence'}: ${date(r.snapshot.due)}<br>${esc(r.stage)}`:'Comprabox está revisando tu solicitud'}${r.paid>0?'<br>'+badge(r.balance>0?'Pago parcial':'Pagado'):''}</div>${r.canRequote?button('Recotizar','requote',false,`data-id="${r.id}"`):`<a class="button" href="#/operaciones/${r.id}">Ver detalle</a>`}</div></article>`).join('')}</div>`;
  }
  function customerHome(){
    return `<section class="home-welcome"><div><p class="eyebrow">Comprabox mayorista</p><h1>Tu negocio.<br>Nuevas posibilidades.</h1><p>Elegí los productos, armá tu selección y dejá que nuestro equipo prepare tu presupuesto.</p><a href="#/cotizar" class="button primary">Preparar una cotización</a></div><div class="home-brand" aria-hidden="true">${icon('operaciones')}<span>comprabox</span><small>TUS PRÓXIMAS IDEAS</small></div></section><div class="home-links"><a class="card home-link" href="#/pedidos">${icon('operaciones')}<div><h2>Mis pedidos y cotizaciones</h2><p>Consultá tus solicitudes y presupuestos.</p></div></a><a class="card home-link" href="#/cotizar">${icon('plus')}<div><h2>Cotización rápida</h2><p>Productos y cantidades en una misma lista.</p></div></a></div>`;
  }
  function dashboard(){
    const stats=[['Por revisar','pending','Solicitudes nuevas'],['Cotizaciones vigentes','active','Esperando una respuesta'],['Cotizaciones vencidas','expired','Listas para recotizar'],['Pedidos confirmados','confirmed','Seguimiento y preparación']];
    return head(admin?'El trabajo de hoy':`Hola, ${profile?.firstName||'bienvenido'}.`,'Tus solicitudes, presupuestos y pedidos, en un solo lugar.',`<a href="#/cotizar" class="button primary">Nueva solicitud</a>`)+`<div class="stats">${stats.map(([label,key,description])=>`<a href="#/${admin?'operaciones':'pedidos'}?estado=${encodeURIComponent(label==='Por revisar'?'Por revisar':label.includes('vigentes')?'Vigente':label.includes('vencidas')?'Vencida':'Confirmada')}" class="stat card"><div class="stat-top"><span class="muted">${label}</span><span class="stat-icon ${key}">${icon(key==='pending'?'operaciones':key==='confirmed'?'check':key==='expired'?'refresh':'clock')}</span></div><strong class="num">${state.stats?.[key]||0}</strong><span class="muted">${description}</span></a>`).join('')}</div><div class="grid"><div class="stack">${card('Solicitudes por revisar',table(state.records.filter(r=>!r.snapshot&&r.commercial==='open').slice(0,5)))}${card('Actividad reciente',`<ol class="timeline">${state.records.flatMap(r=>r.history.filter(e=>!e.internal).map(e=>({...e,id:r.id,number:r.number}))).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)).slice(0,6).map(e=>`<li>${esc(e.text)}<small><a href="#/operaciones/${e.id}">#${e.number}</a> · ${date(e.date)}</small></li>`).join('')||'<li>Las nuevas operaciones aparecerán aquí.</li>'}</ol>`)}</div><aside class="stack">${card('Dólar de referencia',`<p class="price">${state.rate.value?'$ '+number(state.rate.value):'Sin tasa'}</p><p class="muted">${esc(state.rate.source)}${state.rate.capturedAt?'<br>'+date(state.rate.capturedAt):''}</p>${rateNotice()}`)}${card('Próximos pasos','<p>Confirmar una cotización no registra un pago. Los cobros se coordinan fuera de la web.</p>')}</aside></div>`;
  }
  function operationList(query){
    const q=(query.get('q')||'').toLowerCase(),filter=query.get('estado')||'',group=query.get('grupo')||'todos';
    const filtered=state.records.filter(r=>(!filter||(admin?status(r):r.status)===filter)&&(admin||group==='todos'||(group==='confirmados'?r.commercial==='agreed':!['agreed','cancelled','closed'].includes(r.commercial)))&&`${r.number} ${r.contact?.name||''} ${r.contact?.company||''} ${r.lines.map(l=>l.title).join(' ')}`.toLowerCase().includes(q));
    const heading=admin?head('Operaciones','Revisá productos y cantidades antes de publicar un presupuesto.',`<a href="#/cotizar" class="button primary">${icon('plus')} Nueva solicitud</a>`):head(`Hola, ${profile?.firstName||'bienvenido'}.`,'Tus pedidos, presupuestos y próximas compras, en un solo lugar.',`<a href="#/cotizar" class="button primary">${icon('plus')} Nueva cotización</a>`);
    const tabs=admin?'':`<div class="segmented" aria-label="Filtrar pedidos">${[['todos','Todos'],['pendientes','Pendientes'],['confirmados','Confirmados']].map(([key,label])=>`<a href="#/pedidos?grupo=${key}" ${group===key?'aria-current="page"':''}>${label}<small>${state.records.filter(r=>key==='todos'||(key==='confirmados'?r.commercial==='agreed':!['agreed','cancelled','closed'].includes(r.commercial))).length}</small></a>`).join('')}</div>`;
    return heading+`<div class="filter-line">${tabs}<form class="toolbar" data-form="filter"><input name="q" type="search" aria-label="Buscar solicitudes" placeholder="${admin?'Buscar una operación…':'Buscar pedido'}" value="${esc(q)}">${admin?`<label><span class="sr-only">Estado</span><select name="estado">${options([['','Todos los estados'],...['Por revisar','Vigente','Vencida','Confirmada','Cancelada','Finalizada'].map(v=>[v,v])],filter)}</select></label>`:`<input type="hidden" name="grupo" value="${esc(group)}">`}<button class="button">Buscar</button></form></div>${admin?`<section class="card">${table(filtered)}</section>`:customerCards(filtered)}${next?`<div class="actions" style="margin-top:20px">${button('Ver más solicitudes','more')}</div>`:''}`;
  }
  function detail(r){
    if(!r)return '<p class="notice error">No encontramos la operación.</p>';
    const label=admin?status(r):r.status,snap=r.snapshot,actions=admin?`${!snap?button('Editar productos','edit',false,`data-id="${r.id}"`)+button('Publicar presupuesto','publish',true,`data-id="${r.id}"`):button('Confirmar sin cobrar','confirm',true,`data-id="${r.id}"`)+button('Registrar pago','payment',false,`data-id="${r.id}"`)+button('Preparación','stage',false,`data-id="${r.id}"`)}${snap&&!paid(r)&&r.commercial==='open'?button('Nueva versión','revision',false,`data-id="${r.id}"`):''}${expired(r)?button('Recotizar','requote',false,`data-id="${r.id}"`):''}`:`${snap&&r.commercial==='open'&&!r.canRequote?button('Confirmar cotización sin pagar','accept',true,`data-id="${r.id}"`):''}${r.canRequote?button('Recotizar','requote',true,`data-id="${r.id}"`):''}`;
    const paymentRows=r.payments.map(p=>`<tr><td>${date(p.date)}</td><td>${money(p.amount,p.currency)} ${p.currency}</td><td>${esc(p.method)}</td>${admin?`<td>${esc(p.reference)}</td>`:''}</tr>`).join('');
    const contact=admin?r.contact:profile,phone=state.settings.whatsapp;
    const whatsapp=phone?`https://wa.me/${phone}?text=${encodeURIComponent(`Hola, consulto por mi presupuesto #${r.number}. ${money(snap?.usd??total(r))}.`)}`:null;
    return `<a href="#/${admin?'operaciones':'pedidos'}">Volver a ${admin?'operaciones':'mis pedidos'}</a>`+head(`${snap?'Presupuesto':'Solicitud'} #${r.number}`,`Creada el ${date(r.created)}`,['cancelled','closed'].includes(r.commercial)?'':actions)+`${badge(label)}${r.lines.some(l=>l.stock===0)?'<p class="notice">Se solicitaron productos agotados en nuestro stock, su cotización puede ser modificada.</p>':''}<div class="grid" style="margin-top:20px"><div class="stack">${card('Productos de la solicitud',`<div class="table-wrap"><table><thead><tr><th>Producto</th><th>Cantidad</th><th>Unitario USD</th><th>Subtotal</th></tr></thead><tbody>${(snap?.lines||r.lines).map(l=>`<tr><td>${productLabel(l)}</td><td>${l.qty}</td><td>${money(l.unit)}</td><td>${money(l.unit*l.qty)}</td></tr>`).join('')}</tbody></table></div><p class="price">${money(snap?.usd??total(r))}</p><p class="muted">Precios sin impuestos. Envío y personalización se cotizan aparte.</p><details><summary>Información de la solicitud</summary><p>Personalización: ${esc(r.personalization)}</p><p>Medio de pago preferido: ${esc(r.method)}</p><p>${esc(r.message)}</p>${r.source?`<a href="#/operaciones/${r.source}">Ver solicitud de origen</a>`:''}</details>`)}${card('Pagos externos',paymentRows?`<div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Importe</th><th>Medio</th>${admin?'<th>Referencia interna</th>':''}</tr></thead><tbody>${paymentRows}</tbody></table></div>`:'<p class="muted">No hay pagos registrados.</p>')}${card('Historial',`<ol class="timeline">${r.history.slice().reverse().map(e=>`<li>${esc(e.text)}<small>${date(e.date)}${admin?' · '+esc(e.actor):''}</small></li>`).join('')}</ol>`)}${admin?card('Versiones',r.versions.map(v=>`<p>Versión ${v.version} · ${date(v.issued)} · ${money(v.usd)} · ${money(v.ars,'ARS')} ARS</p>`).join('')||'<p class="muted">Todavía no hay versiones publicadas.</p>')+card('Notas internas',`<p class="muted">Solo el equipo</p>${r.notes.map(n=>`<p>${esc(n.text)}<br><small>${date(n.date)} · ${esc(n.actor)}</small></p>`).join('')}<form data-form="note" data-id="${r.id}"><label>Nueva nota interna<textarea name="text" maxlength="2000" required></textarea></label><button class="button" style="margin-top:12px">Agregar nota</button></form>`):''}</div><aside class="stack">${card(snap?'Presupuesto publicado':'Resumen estimado',`<p class="price">${money(snap?.usd??total(r))}</p><p class="num">${snap?money(snap.ars,'ARS')+' ARS':'Sujeto a revisión'}</p>${snap?`<div class="summary-row"><span>Dólar fijado</span><strong>$ ${number(snap.rate)}</strong></div><div class="summary-row"><span>Vigencia</span><span>${esc(TERMS.find(([t])=>t===snap.terms)?.[1]||snap.terms)}</span></div><p>Vence: ${date(snap.due)}</p><p>Pagado: ${money(admin?paid(r):r.paid)}</p><p>Saldo: ${money(admin?balance(r):r.balance)}</p>`:'<p>La vigencia comienza al publicar el presupuesto.</p>'}<p>Preparación: ${esc(r.stage)}</p>${whatsapp?`<a class="button primary" href="${esc(whatsapp)}" target="_blank" rel="noopener">Hablar con Comprabox</a>`:'<p class="muted">El equipo debe configurar el WhatsApp de contacto.</p>'}<p class="muted">La confirmación comercial y el pago son acciones diferentes.</p>`)}${card(admin?'Cliente':'Tus datos',`<strong>${esc(contact?.company||contact?.name||'')}</strong><p>${esc(contact?.name||'')}</p><p>${esc(contact?.email||'')}</p><p>${esc(contact?.phone||'')}</p><p>${esc(contact?.province||'')}</p>`)}${admin&&r.commercial==='open'?card('Seguimiento',`<div class="actions">${button('Cancelar operación','cancel',false,`data-id="${r.id}"`)}${button('Finalizar seguimiento','finish',false,`data-id="${r.id}"`)}</div>`):''}</aside></div>`;
  }
  function quickQuotePage(query){
    const selecting=true;
    const groupedQty=p=>Object.entries(selection).reduce((sum,[id,q])=>sum+(products.find(x=>x.id===id)?.productId===p.productId?q:0),0);
    return head('Cotización rápida','Elegí productos y cantidades para preparar tu presupuesto. Mínimo de 3 unidades por producto.')+rateNotice()+`<form class="toolbar" data-form="catalog-search"><input type="search" name="q" aria-label="Buscar productos" value="${esc(query.get('q')||'')}" placeholder="Buscar por producto o SKU…"><button class="button">Buscar</button></form>${admin&&selecting?`<label>Cliente de Shopify<select data-selected-client>${options([['','Seleccioná un cliente'],...clients.map(c=>[c.id,c.company?`${c.company} · ${c.name}`:c.name])],ui.customer||'')}</select></label>`:''}<div class="quick-layout"><div class="product-grid" style="margin-top:20px">${products.map(p=>`<article class="card product-tile">${p.image?`<img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy">`:''}<h2>${esc(p.name)}</h2><p class="muted">${esc(p.variant)} · ${esc(p.sku)}</p><p>${p.stock===0?badge('Stock cero'):'Disponibilidad sujeta a revisión'}</p><p class="muted">${p.box||'Sin dato'} unidades por caja</p>${p.pricingReady?`<p class="price" data-product-price="${p.id}">${admin?money(unitPrice(p,Math.max(3,groupedQty(p)))):state.rate.value?money(Math.round(unitPrice(p,Math.max(3,groupedQty(p)))*state.rate.value),'ARS'):'Sin tasa'}</p><p class="muted">Por unidad ${admin?'USD':'ARS'} · sin impuestos</p>${selecting?`<label>Cantidad<input type="number" min="0" max="1000000" step="1" data-selection="${p.id}" value="${selection[p.id]||0}" aria-label="Cantidad de ${esc(p.name+' '+p.variant)}"></label>`:''}`:'<p class="notice">Faltan datos para calcular los escalones. El equipo debe completar caja y recargos.</p>'}</article>`).join('')||'<p class="empty">No hay productos para esta búsqueda.</p>'}</div>${productNext?button('Cargar más productos','more-products'):''}${selecting?`<aside class="card card-body quick-summary" style="margin-top:22px"><h2>Tu selección</h2><p data-selection-total>${Object.values(selection).reduce((a,b)=>a+b,0)} unidades seleccionadas.</p><p class="muted">La revisión verificará precios, dólar y disponibilidad en el servidor.</p>${button('Revisar solicitud','review',true)}</aside>`:''}</div>`;
  }
  const ui={customer:'',search:''};
  function clientsPage(){return head('Clientes','Datos reales de Shopify; la gestión conserva el contacto de cada solicitud.')+`<form class="toolbar" data-form="clients-search"><input name="q" type="search" placeholder="Buscar un cliente…" aria-label="Buscar clientes"><button class="button">Buscar</button></form><section class="card table-wrap"><table><thead><tr><th>Cliente</th><th>Contacto</th><th>Provincia</th><th>Acciones</th></tr></thead><tbody>${clients.map(c=>`<tr><td>${esc(c.company||c.name)}<small>${esc(c.company?c.name:'')}</small></td><td>${esc(c.email)}<small>${esc(c.phone)}</small></td><td>${esc(c.province)}</td><td><a href="#/operaciones?q=${encodeURIComponent(c.name)}">Ver operaciones</a> ${button('Editar datos','edit-client',false,`data-customer="${c.id}"`)}</td></tr>`).join('')}</tbody></table></section>${clientNext?button('Cargar más clientes','more-clients'):''}`;}
  function paymentsPage(){const rows=state.records.flatMap(r=>r.payments.map(p=>({...p,r}))).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));return head('Pagos','Registro de cobros realizados fuera de la web. No ejecuta transacciones.')+card('Movimientos de las operaciones cargadas',rows.length?`<div class="table-wrap"><table><thead><tr><th>Operación</th><th>Fecha</th><th>Importe</th><th>Equivalente USD</th><th>Referencia interna</th></tr></thead><tbody>${rows.map(p=>`<tr><td><a href="#/operaciones/${p.r.id}">#${p.r.number}</a></td><td>${date(p.date)}</td><td>${money(p.amount,p.currency)} ${p.currency}</td><td>${money(p.usd)}</td><td>${esc(p.reference)}</td></tr>`).join('')}</tbody></table></div>`:'<p>No hay pagos registrados.</p>');}
  function settingsPage(){return head('Ajustes','El dólar de respaldo no modifica presupuestos ya publicados.')+card('Condiciones de Comprabox',`<form data-form="settings"><div class="fields"><label>Dólar de respaldo (ARS por USD)<input name="fallbackRate" type="number" min="0.01" step="0.01" value="${state.settings.fallbackRate||''}"><small class="muted">Se usa después de dos horas sin una tasa válida.</small></label><label>WhatsApp de Comprabox<input name="whatsapp" inputmode="numeric" value="${esc(state.settings.whatsapp)}" placeholder="5491112345678"></label><label>Vigencia predeterminada<select name="defaultTerms">${options(TERMS,state.settings.defaultTerms)}</select></label></div><p class="notice">Bluelytics se consulta con caché compartida de un minuto. Entre una y dos horas se conserva la última tasa con aviso.</p><p data-form-error class="notice error" hidden></p><button class="button primary">Guardar ajustes</button></form>`);}
  function profilePage(){const p=profile||{};return head('Mi perfil','Tus datos acompañan las nuevas solicitudes.')+card('Datos para cotizar',`<div class="fields">${[['Nombre',`${p.firstName||''} ${p.lastName||''}`],['Email',p.email],['WhatsApp',p.phone],['Provincia',p.province],['Empresa / Negocio',p.company||'Sin informar'],['CUIT',p.cuit||'Sin informar']].map(([l,v])=>`<div><p class="muted">${l}</p><strong>${esc(v)}</strong></div>`).join('')}</div><div class="actions" style="margin-top:22px">${button('Editar mis datos','profile',true)}</div>`);}
  async function render(){
    const {page,id,query}=route();try{
      let content;
      if(id&&page==='operaciones'){if(!record(id)){const result=await api('/record?id='+encodeURIComponent(id));state.records.push(result.record);}content=detail(record(id));}
      else if(page==='inicio')content=admin?dashboard():customerHome();
      else if(['operaciones','pedidos'].includes(page))content=operationList(query);
      else if(page==='cotizar'){if(!products.length)await catalog(query.get('q')||'');if(admin&&page==='cotizar'&&!clients.length)await loadClients();content=quickQuotePage(query);}
      else if(page==='clientes'&&admin){if(!clients.length)await loadClients();content=clientsPage();}
      else if(page==='pagos'&&admin)content=paymentsPage();
      else if(page==='ajustes'&&admin)content=settingsPage();
      else if(page==='perfil'&&!admin)content=profilePage();
      else content=head('Página no encontrada','Elegí una sección del menú.');
      app.innerHTML=frame(content,page);app.querySelector('h1')?.focus({preventScroll:true});
    }catch(e){app.innerHTML=frame(`<p class="notice error" role="alert">${esc(e.message)}</p>${button('Volver a intentar','refresh',true)}`,page);}
  }
  function openModal(title,body,action='submit',label='Guardar',form='action',extra=''){
    modal.innerHTML=`<form data-form="${form}" ${extra}><header class="modal-head"><h2 id="management-modal-title">${esc(title)}</h2>${button('Cerrar','close')}</header><div class="modal-body">${body}<p data-form-error class="notice error" role="alert" hidden></p></div><footer class="modal-foot">${button('Volver','close')}<button class="button primary" ${action==='submit'?'type="submit"':`type="button" data-action="${action}"`}>${label}</button></footer></form>`;
    if(!modal.open)modal.showModal();
  }
  async function command(r,action,values={}){
    const result=await api('/command',{id:r.id,version:r.version,action,commandId:crypto.randomUUID(),...values});
    state.records=state.records.map(x=>x.id===r.id?result.record:x);return result.record;
  }
  function editRows(){return ui.editLines.map(l=>`<tr><td>${productLabel(l)} ${button('Quitar','remove-line',false,`data-variant="${l.id}"`)}</td><td><input aria-label="Cantidad de ${esc(l.title)}" name="qty-${l.id}" type="number" min="1" max="1000000" value="${l.qty}" required></td><td><input aria-label="Precio USD de ${esc(l.title)}" name="price-${l.id}" type="number" min="0" step="0.01" value="${(l.unit/100).toFixed(2)}" required></td></tr>`).join('');}
  function captureEdit(){ui.editLines=ui.editLines.map(l=>({...l,qty:Number(modal.querySelector(`[name="qty-${l.id}"]`).value),unit:Math.round(Number(modal.querySelector(`[name="price-${l.id}"]`).value)*100)}));}
  function profileModal(p,isStaff=false){
    const fields=[['firstName','Nombre',p.firstName,'required'],['lastName','Apellido',p.lastName,''],['phone','WhatsApp',p.phone,'required type="tel"'],['company','Empresa / Negocio (opcional)',p.company,''],['cuit','CUIT (opcional)',p.cuit,'']];
    openModal(isStaff?'Editar datos del cliente':'Editar mis datos',`<div class="fields">${fields.map(([name,label,value,attrs])=>`<label>${label}<input name="${name}" value="${esc(value)}" maxlength="${['firstName','lastName'].includes(name)?100:200}" ${attrs}></label>`).join('')}<label>Provincia<select name="province" required>${options([['','Seleccioná tu provincia'],...PROVINCES.map(v=>[v,v])],p.province)}</select></label><label class="span2">Correo electrónico<input value="${esc(p.email)}" type="email" readonly><small>El cambio del correo se verifica en la cuenta de Shopify.</small></label></div>`,'submit','Guardar datos',isStaff?'staff-profile':'profile');
  }
  function commandModal(action,r){
    let body='',label='Guardar';
    if(action==='edit'){ui.editLines=structuredClone(r.lines);body=`<p>Los ajustes se aplican únicamente a esta solicitud.</p><div class="table-wrap"><table><thead><tr><th>Producto</th><th>Cantidad</th><th>Unitario USD</th></tr></thead><tbody data-edit-rows>${editRows()}</tbody></table></div><div class="toolbar"><label>Agregar variante<select data-add-variant>${options(products.filter(p=>p.pricingReady).map(p=>[p.id,p.name+' '+p.variant]),'')}</select></label>${button('Agregar producto','add-line')}</div>`;}
    if(action==='publish'){body=`${rateNotice()}<p>Se fijará la tasa vigente al publicar. El presupuesto conserva esa referencia durante su vigencia.</p><label>Condición<select name="terms">${options(TERMS,state.settings.defaultTerms)}</select></label><label>Fecha fija, si corresponde<input name="fixed" type="datetime-local"></label>`;label='Publicar presupuesto';}
    if(action==='confirm'||action==='accept'){body='<p>Confirmar expresa el acuerdo comercial. No registra un pago ni reinicia el vencimiento.</p>';label='Confirmar sin pagar';}
    if(action==='payment')body=`<p>Registro de un cobro ya recibido fuera de la web. Saldo: ${money(balance(r))} USD.</p><div class="fields"><label>Importe<input name="amount" type="number" min="0.01" step="0.01" required></label><label>Medio<select name="method">${options(METHODS.map(v=>[v,v]),r.method)}</select></label><label>Moneda<select name="currency">${options(['ARS','USD','USDT'].map(v=>[v,v]),r.method.includes('pesos')?'ARS':r.method.includes('USDT')?'USDT':'USD')}</select></label><label>Fecha<input name="date" type="datetime-local" required value="${new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16)}"></label><label>Referencia interna<input name="reference" maxlength="200"></label><label>Nota interna<input name="note" maxlength="1000"></label></div>`;
    if(action==='stage')body=`<label>Preparación y entrega<select name="stage">${options(STAGES.map(v=>[v,v]),r.stage)}</select></label>`;
    if(action==='cancel')body='<label>Motivo<textarea name="reason" maxlength="1000" required></textarea></label>';
    if(action==='finish')body='<p>Finalizar conserva el saldo y la preparación actuales. No registra un pago ni una entrega.</p>';
    if(action==='revision')body='<p>La versión publicada se conserva en el historial. La nueva versión deberá revisarse y publicarse de nuevo.</p>';
    openModal({edit:'Revisar productos',publish:'Publicar presupuesto',confirm:'Confirmación comercial',accept:'Confirmar cotización',payment:'Registrar pago externo',stage:'Preparación y entrega',cancel:'Cancelar operación',finish:'Finalizar seguimiento',revision:'Crear nueva versión'}[action],body,'submit',label,'command',`data-id="${r.id}" data-command="${action}"`);
  }
  function reviewModal(){
    const q=preview.quote;
    openModal('Revisar solicitud',`<div class="table-wrap"><table><thead><tr><th>Producto</th><th>Cantidad</th><th>Subtotal USD</th></tr></thead><tbody>${q.lines.map(l=>`<tr><td>${productLabel(l)}</td><td>${l.qty}</td><td>${money(l.unit*l.qty)}</td></tr>`).join('')}</tbody></table></div><p class="price">${money(q.ars,'ARS')} ARS</p><p>${money(q.usd)} USD · dólar $ ${number(q.rate)}</p><p class="muted">Precios sin impuestos. Envío y personalización se cotizan aparte.</p>${preview.message?`<p class="notice">${esc(preview.message)}</p>`:''}${q.noStock?'<p class="notice">Se solicitaron productos agotados en nuestro stock, su cotización puede ser modificada.</p>':''}<div class="fields"><label>Medio de pago preferido<select name="method">${options(METHODS.map(v=>[v,v]),ui.method||METHODS[2])}</select></label><label>Personalización<select name="personalization">${options(['No','Sí','Necesito asesoramiento'].map(v=>[v,v]),ui.personalization||'No')}</select></label><label class="span2">Mensaje adicional<textarea name="message" maxlength="2000">${esc(ui.message||'')}</textarea></label></div>`,'submit',q.noStock?'Aceptar aviso y enviar solicitud':'Enviar solicitud','create');
  }
  async function review(source=null){
    if(!source){root.querySelectorAll('[data-selection]').forEach(updateSelection);const selectedClient=$('[data-selected-client]');if(selectedClient)ui.customer=selectedClient.value;}
    const lines=source?source.lines.map(l=>({id:l.id,qty:l.qty})):Object.entries(selection).filter(([,q])=>q>0).map(([id,qty])=>({id,qty}));
    preview={...await api('/estimate',{lines,customer:admin?ui.customer:undefined,source:source?.id}),lines,source:source?.id};stockAccepted=false;reviewModal();
  }
  root.addEventListener('click',async e=>{
    const el=e.target.closest('[data-action]');if(!el)return;e.preventDefault();if(busy)return;
    const action=el.dataset.action,r=record(el.dataset.id);
    try{
      if(action==='close'){modal.close();return;}
      if(action==='refresh'){await load();await render();return;}
      if(action==='more'){await load(true);await render();return;}
      if(action==='more-products'){await catalog(ui.search,true);await render();return;}
      if(action==='more-clients'){await loadClients(ui.clientSearch||'',true);await render();return;}
      if(action==='review'){await review();return;}
      if(action==='requote'){await review(r);return;}
      if(action==='remove-line'){captureEdit();ui.editLines=ui.editLines.filter(l=>l.id!==el.dataset.variant);$('[data-edit-rows]').innerHTML=editRows();return;}
      if(action==='add-line'){captureEdit();const p=products.find(p=>p.id===$('[data-add-variant]').value);if(!p||ui.editLines.some(l=>l.id===p.id))throw new Error('Elegí una variante distinta.');ui.editLines.push({id:p.id,title:p.name,variant:p.variant,sku:p.sku,image:p.image,qty:3,unit:unitPrice(p,3)});$('[data-edit-rows]').innerHTML=editRows();return;}
      if(action==='edit'&&!products.length)await catalog();
      if(action==='edit-client'){const data=await api('/profile?customer='+el.dataset.customer);ui.clientProfile=data.profile;profileModal(data.profile,true);return;}
      if(action==='profile'){
        profileModal(profile);return;
      }
      if(r)commandModal(action,r);
    }catch(error){toast(error.message);}
  });
  function updateSelection(input){
    const q=Number(input.value);if(!Number.isSafeInteger(q)||q<0||q>1000000)return;
    if(q)selection[input.dataset.selection]=q;else delete selection[input.dataset.selection];saveSelection();preview=null;
    const counter=$('[data-selection-total]');if(counter)counter.textContent=Object.values(selection).reduce((a,b)=>a+b,0)+' unidades seleccionadas.';
    root.querySelectorAll('[data-product-price]').forEach(node=>{const p=products.find(p=>p.id===node.dataset.productPrice);if(!p)return;const grouped=Object.entries(selection).reduce((sum,[id,n])=>sum+(products.find(p=>p.id===id)?.productId===p.productId?n:0),0),unit=unitPrice(p,Math.max(3,grouped));node.textContent=admin?money(unit):state.rate.value?money(Math.round(unit*state.rate.value),'ARS'):'Sin tasa';});
  }
  root.addEventListener('input',e=>{if(e.target.matches('[data-selection]'))updateSelection(e.target);});
  root.addEventListener('change',e=>{
    if(e.target.matches('[data-selected-client]'))ui.customer=e.target.value;
    if(e.target.matches('[data-selection]')){
      updateSelection(e.target);
    }
    if(e.target.name==='method'&&modal.querySelector('[name="currency"]'))modal.querySelector('[name="currency"]').value=e.target.value.includes('pesos')?'ARS':e.target.value.includes('USDT')?'USDT':'USD';
  });
  root.addEventListener('submit',async e=>{
    const form=e.target,kind=form.dataset.form;if(!kind)return;e.preventDefault();if(busy)return;
    busy=true;const values=Object.fromEntries(new FormData(form)),submit=form.querySelector('button[type="submit"],button:not([type])');if(submit)submit.disabled=true;
    const errorNode=form.querySelector('[data-form-error]');if(errorNode)errorNode.hidden=true;
    try{
      if(kind==='search'||kind==='filter'){go(`/${admin?'operaciones':'pedidos'}?`+new URLSearchParams(values));return;}
      if(kind==='catalog-search'){ui.search=values.q;await catalog(values.q);await render();return;}
      if(kind==='clients-search'){ui.clientSearch=values.q;await loadClients(values.q);await render();return;}
      if(kind==='settings'){await api('/settings',{version:state.settings.version,fallbackRate:values.fallbackRate?Number(values.fallbackRate):null,whatsapp:values.whatsapp,defaultTerms:values.defaultTerms});await load();await render();toast('Ajustes guardados.');return;}
      if(kind==='profile'){const result=await api('',{...values,email:profile.email,version:profile.version,csrf:profile.csrf},root.dataset.profile);profile=result.profile;modal.close();await render();toast('Datos guardados.');return;}
      if(kind==='staff-profile'){const p=ui.clientProfile;await api('/profile?customer='+p.customer,{...values,email:p.email,version:p.version,csrf:p.csrf});await loadClients(ui.clientSearch||'');modal.close();await render();toast('Datos del cliente guardados.');return;}
      if(kind==='note'){await command(record(form.dataset.id),'note',{text:values.text});await render();toast('Nota interna guardada.');return;}
      if(kind==='command'){
        const r=record(form.dataset.id),action=form.dataset.command;
        if(action==='edit')values.lines=ui.editLines.map(l=>({id:l.id,qty:Number(values[`qty-${l.id}`]),price:values[`price-${l.id}`]}));
        if(values.date)values.date=new Date(values.date).toISOString();if(values.fixed)values.fixed=new Date(values.fixed).toISOString();
        await command(r,action,values);modal.close();await render();toast(action==='payment'?'Pago externo registrado.':'Operación actualizada.');return;
      }
      if(kind==='create'){
        Object.assign(ui,values);
        const payload={lines:preview.lines,source:preview.source,customer:admin?ui.customer:undefined,...values};
        const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(payload)))),b=>b.toString(16).padStart(2,'0')).join('');
        if(inFlight&&inFlight.fingerprint&&inFlight.fingerprint!==fingerprint)throw new Error('Hay un envío anterior por verificar. Recuperá esa selección antes de crear otra solicitud.');
        if(!inFlight){inFlight={id:crypto.randomUUID(),fingerprint};try{sessionStorage.setItem(requestKey,JSON.stringify(inFlight));}catch{}}
        const result=await api(preview.source?'/requote':'/create',{...payload,requestId:inFlight.id,observed:preview.observed,stockAccepted:stockAccepted||preview.quote.noStock});
        if(result.state==='changed'||result.state==='stock'){preview={...preview,...result,message:result.message||'Los importes se actualizaron. Revisá el nuevo cálculo antes de enviarlo.'};stockAccepted=result.state==='stock';reviewModal();return;}
        const submitted=preview.lines;let latest=selection;try{latest=JSON.parse(localStorage.getItem(basketKey)||'{}');}catch{}
        for(const l of submitted)if(latest[l.id]===l.qty)delete latest[l.id];selection=latest;saveSelection();
        inFlight=null;try{sessionStorage.removeItem(requestKey);}catch{}modal.close();
        state.records=[result.record,...state.records.filter(r=>r.id!==result.record.id)];
        if(admin){go('/operaciones/'+result.record.id);toast('Solicitud creada.');}
        else{app.innerHTML=frame(head(`Solicitud #${result.record.number} recibida`,'Comprabox revisará los productos y preparará tu presupuesto.')+'<p>El pago se coordina fuera de la web. Volverás al inicio en tres segundos.</p><a class="button primary" href="/">Volver a la tienda</a>','pedidos');successTimer=setTimeout(()=>location.assign('/'),3000);}
      }
    }catch(error){if(errorNode?.isConnected){errorNode.textContent=error.message;errorNode.hidden=false;}else toast(error.message);}
    finally{busy=false;if(submit?.isConnected)submit.disabled=false;}
  });
  window.addEventListener('hashchange',()=>{clearTimeout(successTimer);render();});
  const refreshTimer=setInterval(()=>{if(!document.hidden&&!busy&&!modal.open&&route().page!=='cotizar')load().then(render).catch(()=>{});},60000);
  window.addEventListener('pagehide',()=>clearInterval(refreshTimer),{once:true});
  load().then(render).catch(error=>{app.innerHTML=`<div class="customer-main"><h1>Comprabox</h1><p class="notice error" role="alert">${esc(error.message)}</p>${button('Volver a intentar','refresh',true)}</div>`;});
}

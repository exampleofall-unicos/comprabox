import { TERMS, METHODS, STAGES, total, paid, balance, status, expired, unitPrice } from './management-domain.mjs';
import { paymentState } from './management-ledger.mjs';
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
  const paths={bag:'M6 7h12l1 14H5L6 7ZM9 7V5a3 3 0 0 1 6 0v2',trash:'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 10v8M14 10v8',clock:'M12 8v4l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',check:'m5 12 4 4L19 6',search:'m21 21-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',plus:'M12 5v14M5 12h14',inicio:'M3 10 12 3l9 7v11h-6v-7H9v7H3Z',operaciones:'M3 7l9-5 9 5v10l-9 5-9-5Zm0 0 9 5 9-5M12 12v10M16.5 4.5l-9 5v5',clientes:'M4 21v-3a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v3M16 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0',pagos:'M3 5h17v15H3V5Zm12 5h6v6h-6z',refresh:'M20 7a9 9 0 1 0 1 8M20 2v6h-6',ajustes:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM9 2h6l1 4 4 2 2 5-3 4-2 4H8l-3-4-3-4 2-5 4-2Z'};
  const icon=n=>`<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="${paths[n]||paths.operaciones}"/></svg>`;
  const refreshButton=()=>button(icon('refresh'),'refresh',false,'aria-label="Actualizar" title="Actualizar"');
  let account=null,accountCustomer='',paymentReports=[];
  let state={records:[],settings:{},rate:{}},products=[],clients=[],profile=null,csrf='',next=null,productNext=null,clientNext=null,busy=false,toastTimer,successTimer;
  let preview=null,stockAccepted=false,inFlight=null,selection={};
  let catalogSearch=null,catalogCollection='',collections=null,clientsSearch=null,filterTimer,filterVersion=0,renderVersion=0,clockOffset=0,loadedStateFilter='',loadVersion=0;
  const productIndex=new Map(),now=()=>Date.now()+clockOffset,viewStatus=r=>status(r,now());
  const filterForms=new Set(['search','filter','catalog-search','clients-search']);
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
  const stateFilter=()=>!admin&&route().page==='pedidos'?route().query.get('estado')||'':'';
  async function load(append=false) {
    const version=++loadVersion,filter=stateFilter(),params=new URLSearchParams();if(append&&next)params.set('before',next);if(filter)params.set('estado',filter);
    const data=await api('/state'+(params.size?'?'+params:''));
    const latestProfile=!admin?(await api('',null,root.dataset.profile)).profile:null;
    if(version!==loadVersion||filter!==stateFilter())return;
    if(data.serverTime)clockOffset=Date.parse(data.serverTime)-Date.now();
    if(!admin){account=data.account;accountCustomer=root.dataset.customer;}
    state={...data,records:append?[...state.records,...data.records]:data.records};next=data.nextCursor;csrf=data.csrf||csrf;loadedStateFilter=filter;
    if(!admin)profile=latestProfile;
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
  async function catalog(search='',append=false,isCurrent=()=>true,collection='') {
    const q=new URLSearchParams({q:search});if(collection)q.set('collection',collection);if(append&&productNext)q.set('after',productNext);
    const data=await api('/catalog?'+q);if(!isCurrent())return;
    for(const p of data.products)productIndex.set(p.id,p);products=append?[...products,...data.products]:data.products;productNext=data.nextCursor;catalogSearch=search;catalogCollection=collection;
  }
  async function hydrateSelection(isCurrent){
    const missing=Object.entries(selection).filter(([id,qty])=>/^\d{1,20}$/.test(id)&&Number.isSafeInteger(qty)&&qty>0&&!productIndex.has(id)).map(([id])=>id);
    for(let i=0;i<missing.length;i+=100){
      const ids=missing.slice(i,i+100),data=await api('/catalog?ids='+ids.join(','));if(!isCurrent())return;
      for(const id of ids)productIndex.set(id,null);
      for(const p of data.products)productIndex.set(p.id,p);
    }
  }
  async function loadClients(search='',append=false,isCurrent=()=>true) {
    const q=new URLSearchParams({q:search});if(append&&clientNext)q.set('after',clientNext);
    const data=await api('/clients?'+q);if(!isCurrent())return;
    clients=append?[...clients,...data.clients]:data.clients;clientNext=data.nextCursor;clientsSearch=search;
  }
  const record=id=>state.records.find(r=>r.id===id);
  function rateNotice(){return state.rate.warning?`<p class="notice">${esc(state.rate.warning)}</p>`:!state.rate.available?'<p class="notice error">No hay una tasa vigente. Podés conservar tu selección; para enviarla necesitamos actualizar el dólar o configurar el respaldo.</p>':state.rate.fallback?'<p class="notice">Se utiliza el dólar de respaldo configurado por Comprabox.</p>':'';}
  function head(title,description,actions=''){return `<header class="head"><div>${admin?'':'<p class="eyebrow">Mi cuenta</p>'}<h1 tabindex="-1">${esc(title)}</h1>${description?`<p>${esc(description)}</p>`:''}</div><div class="actions">${actions}</div></header>`;}
  function frame(content,page) {
    if(!admin)return `<div class="customer-main"><nav class="customer-nav" aria-label="Mi cuenta">${[['inicio','Dashboard'],['pedidos','Mis pedidos'],['cotizar','Cotización rápida'],['cuenta','Estado de cuenta'],['perfil','Mi perfil']].map(([p,l])=>`<a href="#/${p}" ${page===p?'aria-current="page"':''}>${icon(p==='pedidos'?'operaciones':p==='perfil'?'clientes':p==='cotizar'?'plus':'inicio')}${l}</a>`).join('')}${refreshButton()}</nav><main id="management-content">${content}</main></div>`;
    return `<div class="shell"><aside class="sidebar"><a class="brand" href="#/inicio"><span class="brand-mark">${icon('operaciones')}</span><span>comprabox<small>COTIZACIONES</small></span></a><div><nav class="nav" aria-label="Navegación principal">${[['inicio','Inicio'],['operaciones','Operaciones'],['clientes','Clientes'],['pagos','Pagos'],['ajustes','Ajustes']].map(([p,l])=>`<a href="#/${p}" ${page===p?'aria-current="page"':''}>${icon(p)}${l}</a>`).join('')}</nav></div><div class="sidebar-note"><strong>Todo empieza con una solicitud.</strong><p class="muted">Revisá, cotizá y acompañá cada pedido hasta su entrega.</p></div><div class="operator"><span class="avatar">CB</span><div>Equipo Comprabox<small>Administración</small></div></div></aside><div class="workspace"><header class="topbar"><form data-form="search">${icon('search')}<input name="q" type="search" placeholder="Buscar una operación o cliente…" aria-label="Buscar operaciones" value="${esc(page==='operaciones'?route().query.get('q')||'':'')}"></form><span class="muted">${date(new Date().toISOString())}</span>${refreshButton()}<span class="avatar">CB</span></header><main class="main" id="management-content">${content}<footer class="footer">Comprabox · Gestión simple, de principio a fin.</footer></main></div></div>`;
  }
  const productLabel=l=>`<div class="product">${l.image?`<img src="${esc(l.image)}" alt="" loading="lazy">`:''}<div><strong>${esc(l.title||l.name)}</strong><small>${esc(l.variant||'')} ${esc(l.sku||'')}</small></div></div>`;
  function table(records) {
    if(!records.length)return '<div class="empty">No hay operaciones para mostrar.</div>';
    return `<div class="table-wrap"><table><thead><tr><th>Operación</th>${admin?'<th>Cliente</th>':''}<th>Productos</th><th>Importe USD</th><th>Estado</th><th>Acción</th></tr></thead><tbody>${records.map(r=>`<tr><td><a href="#/operaciones/${r.id}"><strong>#${r.number}</strong></a><small>${date(r.created)}</small></td>${admin?`<td>${esc(r.contact.company||r.contact.name)}<small>${esc(r.contact.company?r.contact.name:r.contact.email)}</small></td>`:''}<td>${r.lines.reduce((s,l)=>s+l.qty,0)} unidades<small>${r.lines.length} variantes</small></td><td class="num">${money(r.snapshot?.usd??total(r))}<small>${r.snapshot?money(r.snapshot.ars,'ARS')+' ARS':'Estimado'}</small></td><td>${badge(viewStatus(r))}<small>${r.stage}</small></td><td><a class="button" href="#/operaciones/${r.id}">Ver detalle</a></td></tr>`).join('')}</tbody></table></div>`;
  }
  function customerCards(records){
    if(!records.length)return '<div class="card empty">No hay solicitudes para este filtro.</div>';
    return `<div class="order-grid">${records.map(r=>`<article class="card quote-card"><div class="order-card-head"><div><h2><a href="#/operaciones/${r.id}">${r.snapshot?'Presupuesto':'Solicitud'} #${r.number}</a></h2><p class="muted">${date(r.created)}</p></div>${badge(viewStatus(r))}</div><div class="order-products"><div class="thumb-stack">${r.lines.slice(0,2).map(l=>l.image?`<img src="${esc(l.image)}" alt="" loading="lazy">`:`<span class="product-placeholder">${icon('operaciones')}</span>`).join('')}</div><div><strong>${esc(r.lines[0]?.title||'Productos')}${r.lines.length>1?` y ${r.lines.length-1} más`:''}</strong><p class="muted">${r.lines.reduce((n,l)=>n+l.qty,0)} unidades · ${r.lines.length} ${r.lines.length===1?'producto':'productos'}</p></div></div><p class="price">${money(r.snapshot?.usd??total(r))}</p><p class="order-ars">${r.snapshot?money(r.snapshot.ars,'ARS')+' ARS · Importe cotizado':'Importe estimado · Pendiente de revisión'}</p><div class="order-card-bottom"><div class="order-caption">${r.snapshot?`${countdown(r)}<br>${esc(r.stage)}`:'Comprabox está revisando tu solicitud'}${r.paid>0?'<br>'+badge(r.balance>0?'Pago parcial':'Pagado'):''}</div>${r.canRequote?button('Recotizar','requote',false,`data-id="${r.id}"`):`<a class="button" href="#/operaciones/${r.id}">Ver detalle</a>`}</div></article>`).join('')}</div>`;
  }
  function countdownText(r){
    if(!r.snapshot)return 'Pendiente de cotización';
    if(['cancelled','closed'].includes(r.commercial))return viewStatus(r);
    if(!r.snapshot.due)return 'Vigente hasta la entrega';
    const seconds=Math.max(0,Math.ceil((Date.parse(r.snapshot.due)-now())/1000));
    if(!seconds)return paid(r)>0?'Plazo cumplido · Pago registrado':'Cotización vencida';
    const days=Math.floor(seconds/86400),hours=Math.floor(seconds%86400/3600),minutes=Math.floor(seconds%3600/60),rest=seconds%60;
    return `Vence en ${days?days+' d ':''}${String(hours).padStart(2,'0')} h ${String(minutes).padStart(2,'0')} min ${String(rest).padStart(2,'0')} s`;
  }
  function countdown(r){return `<span class="quote-countdown" role="timer" aria-live="off" data-quote-countdown="${r.id}" data-expired="${expired(r,now())}">${esc(countdownText(r))}</span>`;}
  function tickCountdowns(){
    let changed=false;
    root.querySelectorAll('[data-quote-countdown]').forEach(node=>{
      const r=record(node.dataset.quoteCountdown);if(!r)return;
      node.textContent=countdownText(r);node.dataset.expired=String(expired(r,now()));
      const current=viewStatus(r);
      if(!admin&&r.status!==current){
        if(state.statusCounts){state.statusCounts[r.status]=Math.max(0,(state.statusCounts[r.status]||0)-1);state.statusCounts[current]=(state.statusCounts[current]||0)+1;}
        r.status=current;r.canRequote=expired(r,now());changed=true;
      }
    });
    if(changed&&!modal.open&&!busy)render(true);
  }

  const chargeNames={shipping:'Envío',personalization:'Personalización',tax:'Impuestos',discount:'Descuento'};
  function chargesCard(r){
    return card('Cargos y descuentos',`<p class="muted">Los cargos adicionales se pagan aparte del saldo de productos.</p>${(r.charges||[]).map(c=>`<div class="summary-row"><span>${chargeNames[c.kind]} · ${esc(c.reason)}<small>${c.kind==='discount'?'Descuento aplicado a productos':c.paid?'Abonado':'Pendiente'}</small></span><span>${c.kind==='discount'?'− ':''}${money(c.amount,c.currency||'ARS')}${admin&&c.kind!=='discount'?`<label class="checkbox-field"><input type="checkbox" data-charge="${c.id}" data-order="${r.id}" ${c.paid?'checked':''}>${c.kind==='shipping'?'Envío abonado':'Cargo abonado'}</label>`:''}</span></div>`).join('')||'<p class="muted">Sin cargos adicionales.</p>'}${admin&&r.commercial!=='cancelled'?button('Agregar cargo o descuento','adjust',false,`data-id="${r.id}"`):''}`);
  }
  function accountCards(){
    if(!account)return '';
    const net=account.net||0,accountLink='#/cuenta'+(admin?'?cliente='+accountCustomer:'');
    return `<div class="stats account-stats"><a class="stat card" href="${accountLink}"><span class="muted">${net<0?'Saldo a favor':'Saldo pendiente'}</span><strong class="num" data-account-net>${net<0?'+ ':''}${money(Math.abs(net))}</strong><small>${account.ars===null?'Sin tasa disponible':money(Math.abs(account.ars),'ARS')+' ARS aprox.'}</small>${account.credit>0&&account.debt>0?'<small>Hay crédito disponible pendiente de aplicación.</small>':''}</a><a class="stat card" href="${accountLink}${admin?'&':'?'}seccion=pedidos"><span class="muted">Pedidos con saldo</span><strong class="num">${account.orders.length}</strong><small>Ver saldos individuales</small></a><a class="stat card" href="${accountLink}${admin?'&':'?'}seccion=pagos"><span class="muted">Pagos registrados</span><strong class="num">${money(account.paymentsUsd)}</strong><small>${account.paymentsCount} pagos acreditados</small></a></div>`;
  }
  function reportsCard(reports){
    return card(admin?'Pagos informados por clientes':'Pagos informados',reports.length?`<div class="table-wrap"><table><thead><tr><th>Fecha</th>${admin?'<th>Cliente</th>':''}<th>Importe</th><th>Estado</th><th>Comprobante y acciones</th></tr></thead><tbody>${reports.map(p=>`<tr><td>${date(p.date)}</td>${admin?`<td><a href="#/cuenta?cliente=${p.customer}">Cliente ${p.customer}</a></td>`:''}<td>${money(p.amount,p.currency)}</td><td>${badge(p.status==='pending'?'Por verificar':p.status==='approved'?'Acreditado':'Rechazado')}${p.rejection?`<small>${esc(p.rejection)}</small>`:''}</td><td>${p.attachment?button('Descargar comprobante','payment-file',false,`data-report="${p.id}"`):'Sin adjunto'}${admin&&p.status==='pending'?button('Revisar pago','approve-report',true,`data-report="${p.id}"`)+button('Rechazar','reject-report',false,`data-report="${p.id}"`):''}</td></tr>`).join('')}</tbody></table></div>`:'<p class="muted">No hay pagos informados pendientes de revisión.</p>');
  }
  function accountPage(){
    const orders=account.orders,receipts=account.receipts,creditOrders=account.creditOrders||[];
    return head('Estado de cuenta','Los pagos informados se acreditan después de la verificación de Comprabox.',button(admin?'Registrar pago':'Informar pago',admin?'account-payment':'report-payment',true))+accountCards()+rateNotice()+card('Pedidos con saldo',`<p>Deuda de productos: ${money(account.debt)} · Saldo a favor disponible: ${money(account.credit)}</p><p class="muted">Seleccioná pedidos para indicar dónde aplicar el pago. Sin selección se reparte en partes iguales entre todos los pedidos con saldo.</p>${orders.length?`<div class="table-wrap"><table><thead><tr><th>Seleccionar</th><th>Pedido</th><th>Estado</th><th>Total USD</th><th>Pagado USD</th><th>Saldo USD</th></tr></thead><tbody>${orders.map(r=>`<tr><td><input type="checkbox" data-account-order="${r.id}" aria-label="Seleccionar pedido ${r.number}"></td><td><a href="#/operaciones/${r.id}">#${r.number}</a></td><td>${r.stage==='Entregado'?'Finalizado':esc(r.stage)} · ${r.paymentState}</td><td>${money(r.total)}</td><td>${money(r.paid)}</td><td>${money(r.balance)}</td></tr>`).join('')}</tbody></table></div>`:'<p>No hay pedidos con saldo pendiente.</p>'}${account.credit>0&&creditOrders.length?`<p>También podés aplicar crédito a cotizaciones confirmadas en vigencia:</p>${creditOrders.map(r=>`<label class="checkbox-field"><input type="checkbox" data-credit-order="${r.id}">Pedido #${r.number} · ${money(r.balance)}</label>`).join('')}`:''}${account.credit>0&&(orders.length||creditOrders.length)?`<div class="actions">${button(admin?'Aplicar saldo a favor':'Solicitar aplicación de saldo a favor',admin?'apply-credit':'request-credit',false)}</div>`:''}`)+card('Pagos registrados',`<div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Importe recibido</th><th>Equivalente USD</th><th>Aplicación</th>${admin?'<th>Acciones</th>':''}</tr></thead><tbody>${receipts.map(p=>`<tr><td>${date(p.date)}</td><td>${money(p.amount,p.currency)}<small>${p.currency==='ARS'?'Dólar: '+number(p.rate)+' · '+esc(p.rateSource):'Equivalencia USD 1:1'}</small></td><td>${money(p.usd)}${p.reversedAt?'<small>Revertido</small>':''}</td><td>${p.allocations.map(a=>`<a href="#/operaciones/${a.id}">Pedido #${orders.find(r=>r.id===a.id)?.number||state.records.find(r=>r.id===a.id)?.number||a.number||'ver'}</a>: ${money(a.usd)}`).join('<br>')}${!p.reversedAt&&p.remaining>0?`<small>${money(p.remaining)} sin aplicar</small>`:''}</td>${admin?`<td>${!p.reversedAt?button('Revertir registro','reverse-payment',false,`data-receipt="${p.id}"`):'Revertido'}</td>`:''}</tr>`).join('')}${account.legacy.map(p=>`<tr><td>${date(p.date)}</td><td>${money(p.amount,p.currency)}</td><td>${money(p.usd)}</td><td><a href="#/operaciones/${p.order}">#${p.number}</a></td>${admin?'<td>Registro anterior conservado</td>':''}</tr>`).join('')||`<tr><td colspan="5">No hay pagos acreditados.</td></tr>`}</tbody></table></div>`)+reportsCard(account.reports);
  }
  function paymentFields(defaultMethod='Transferencia en pesos'){
    return `<div class="fields"><label>Importe recibido<input name="amount" type="number" min="0.01" step="0.01" required></label><label>Medio<select name="method">${options(METHODS.map(v=>[v,v]),defaultMethod)}</select></label><label>Moneda<select name="currency">${options(['ARS','USD','USDT'].map(v=>[v,v]),defaultMethod.includes('pesos')?'ARS':defaultMethod.includes('USDT')?'USDT':'USD')}</select></label><label>Fecha del pago<input name="date" type="datetime-local" step="0.001" required value="${new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,23)}"></label><label>Referencia<input name="reference" maxlength="200"></label></div>`;
  }
  function paymentModal(action,report=null,order=null){
    ui.paymentOrders=[...root.querySelectorAll(['apply-credit','request-credit'].includes(action)?'[data-account-order]:checked,[data-credit-order]:checked':'[data-account-order]:checked')].map(n=>n.dataset.accountOrder||n.dataset.creditOrder);
    ui.creditDate=new Date().toISOString();ui.paymentReport=report;ui.paymentAccountVersion=account?.version;
    if(action==='approve-report'){
      openModal('Verificar pago informado',`<p>${money(report.amount,report.currency)} · ${esc(report.method)} · ${date(report.date)}</p><p>${esc(report.message||'')}</p>${report.attachment?button('Descargar comprobante','payment-file',false,`data-report="${report.id}"`):''}<p>Confirmá solamente dinero efectivamente recibido. La acreditación se realiza una sola vez.</p>${report.order?'<label class="checkbox-field"><input type="checkbox" name="inValidity">Pago realizado en vigencia de presupuesto</label><label>Motivo de acreditación en vigencia<input name="reason" maxlength="500"></label>':''}`,'submit','Acreditar pago','ledger',`data-command="${action}"`);return;
    }
    if(['apply-credit','request-credit'].includes(action)){
      if(!ui.paymentOrders.length)throw new Error('Seleccioná los pedidos donde querés aplicar el saldo a favor.');
      openModal('Aplicar saldo a favor',`<p>Se aplicará el crédito disponible a los ${ui.paymentOrders.length} pedidos seleccionados. No se registra un nuevo ingreso de dinero.</p>`,'submit',admin?'Aplicar saldo':'Solicitar aplicación','ledger',`data-command="${action}"`);return;
    }
    openModal(admin?'Registrar pago de cuenta':'Informar un pago',`<p>${admin?'Registro de dinero recibido.':'Comprabox verificará el comprobante antes de modificar tu saldo.'}</p><p class="muted">Los pagos de estado de cuenta utilizan el dólar vigente al acreditarse: ${state.rate.value?money(Math.round(state.rate.value*100),'ARS'):'sin tasa disponible'}.</p><p>${ui.paymentOrders.length?ui.paymentOrders.length+' pedidos seleccionados.':'El pago se distribuirá en partes iguales entre todos los pedidos con saldo.'}</p>${paymentFields()}${!admin?`<label>Destino<select name="order">${options([['','Estado de cuenta'],...state.records.filter(r=>r.snapshot&&r.commercial!=='cancelled'&&r.stage!=='Entregado'&&(!r.snapshot.due||Date.parse(r.snapshot.due)>now())).map(r=>[r.id,'Pedido #'+r.number])],order||'')}</select></label>`:''}${!admin?'<label>Comprobante (PDF, PNG, JPEG o WebP, hasta 1 MB)<input name="receiptFile" type="file" accept="application/pdf,image/png,image/jpeg,image/webp"></label><label>Mensaje<textarea name="message" maxlength="1000"></textarea></label>':'<label>Nota interna<textarea name="note" maxlength="1000"></textarea></label>'}`,'submit',admin?'Registrar pago':'Enviar para verificar','ledger',`data-command="${action}"`);
  }

  function customerDashboard(){
    const groups=[['Por revisar','Solicitudes por revisar'],['Vigente','Cotizaciones vigentes'],['Vencida','Cotizaciones vencidas'],['Confirmada','Pedidos confirmados'],['Cancelada','Canceladas'],['Finalizada','Finalizadas']];
    const metrics=groups.map(([key,label])=>`<a class="stat card" href="#/pedidos?estado=${encodeURIComponent(key)}"><div class="stat-top"><span class="muted">${label}</span><span class="stat-icon">${icon(key==='Confirmada'?'check':key==='Vencida'?'clock':'operaciones')}</span></div><strong class="num">${state.statusCounts?.[key]||0}</strong></a>`).join('');
    const sections=groups.map(([key,label])=>{const records=state.records.filter(r=>viewStatus(r)===key);return records.length?`<section class="dashboard-group"><div class="card-head"><h2>${label}</h2><a href="#/pedidos?estado=${encodeURIComponent(key)}">Ver pedidos</a></div>${customerCards(records)}</section>`:'';}).join('');
    return head('Dashboard',`Hola, ${profile?.firstName||'bienvenido'}. Este es el estado de tus pedidos y cotizaciones.`,`<a href="#/cotizar" class="button primary">Nueva cotización</a>`)+`${accountCards()}<div class="stats customer-stats">${metrics}</div><div class="stack">${sections||'<div class="card empty">Todavía no hay solicitudes. Prepará tu primera cotización.</div>'}</div>${next?`<p class="muted">Se muestran las solicitudes más recientes.</p>${button('Ver más solicitudes','more')}`:''}`;
  }
  function dashboard(){
    const stats=[['Por revisar','pending','Solicitudes nuevas'],['Cotizaciones vigentes','active','Esperando una respuesta'],['Cotizaciones vencidas','expired','Listas para recotizar'],['Pedidos confirmados','confirmed','Seguimiento y preparación']];
    return head(admin?'El trabajo de hoy':`Hola, ${profile?.firstName||'bienvenido'}.`,'Tus solicitudes, presupuestos y pedidos, en un solo lugar.',`<a href="#/cotizar" class="button primary">Nueva solicitud</a>`)+`<div class="stats">${stats.map(([label,key,description])=>`<a href="#/${admin?'operaciones':'pedidos'}?estado=${encodeURIComponent(label==='Por revisar'?'Por revisar':label.includes('vigentes')?'Vigente':label.includes('vencidas')?'Vencida':'Confirmada')}" class="stat card"><div class="stat-top"><span class="muted">${label}</span><span class="stat-icon ${key}">${icon(key==='pending'?'operaciones':key==='confirmed'?'check':key==='expired'?'refresh':'clock')}</span></div><strong class="num">${state.stats?.[key]||0}</strong><span class="muted">${description}</span></a>`).join('')}</div><div class="grid"><div class="stack">${card('Solicitudes por revisar',table(state.records.filter(r=>!r.snapshot&&r.commercial==='open').slice(0,5)))}${card('Actividad reciente',`<ol class="timeline">${state.records.flatMap(r=>r.history.filter(e=>!e.internal).map(e=>({...e,id:r.id,number:r.number}))).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)).slice(0,6).map(e=>`<li>${esc(e.text)}<small><a href="#/operaciones/${e.id}">#${e.number}</a> · ${date(e.date)}</small></li>`).join('')||'<li>Las nuevas operaciones aparecerán aquí.</li>'}</ol>`)}</div><aside class="stack">${card('Dólar de referencia',`<p class="price">${state.rate.value?'$ '+number(state.rate.value):'Sin tasa'}</p><p class="muted">${esc(state.rate.source)}${state.rate.capturedAt?'<br>'+date(state.rate.capturedAt):''}</p>${rateNotice()}`)}${card('Próximos pasos','<p>Confirmar una cotización no registra un pago. Los cobros se coordinan fuera de la web.</p>')}</aside></div>`;
  }
  function operationList(query){
    const search=query.get('q')||'',q=search.toLowerCase(),filter=query.get('estado')||'',group=query.get('grupo')||'todos';
    const filtered=state.records.filter(r=>(!filter||(viewStatus(r))===filter)&&(admin||group==='todos'||(group==='confirmados'?r.commercial==='agreed':!['agreed','cancelled','closed'].includes(r.commercial)))&&`${r.number} ${r.contact?.name||''} ${r.contact?.company||''} ${r.lines.map(l=>l.title).join(' ')}`.toLowerCase().includes(q));
    const heading=admin?head('Operaciones','Revisá productos y cantidades antes de publicar un presupuesto.',`<a href="#/cotizar" class="button primary">${icon('plus')} Nueva solicitud</a>`):head(`Hola, ${profile?.firstName||'bienvenido'}.`,'Tus pedidos, presupuestos y próximas compras, en un solo lugar.',`<a href="#/cotizar" class="button primary">${icon('plus')} Nueva cotización</a>`);
    const tabs=admin?'':`<div class="segmented" aria-label="Filtrar pedidos">${[['todos','Todos'],['pendientes','Pendientes'],['confirmados','Confirmados']].map(([key,label])=>`<a href="#/pedidos?grupo=${key}" ${group===key?'aria-current="page"':''}>${label}<small>${state.records.filter(r=>key==='todos'||(key==='confirmados'?r.commercial==='agreed':!['agreed','cancelled','closed'].includes(r.commercial))).length}</small></a>`).join('')}</div>`;
    return heading+`${!admin&&filter?`<p class="muted">Estado: ${badge(filter)} <a href="#/pedidos">Ver todos</a></p>`:''}<div class="filter-line">${tabs}<form class="toolbar" data-form="filter"><input name="q" type="search" aria-label="Buscar solicitudes" placeholder="${admin?'Buscar una operación…':'Buscar pedido'}" value="${esc(search)}">${admin?`<label><span class="sr-only">Estado</span><select name="estado">${options([['','Todos los estados'],...['Por revisar','Vigente','Vencida','Confirmada','Cancelada','Finalizada'].map(v=>[v,v])],filter)}</select></label>`:`<input type="hidden" name="grupo" value="${esc(group)}">${filter?`<input type="hidden" name="estado" value="${esc(filter)}">`:''}`}</form></div>${admin?`<section class="card">${table(filtered)}</section>`:customerCards(filtered)}${next?`<div class="actions" style="margin-top:20px">${button('Ver más solicitudes','more')}</div>`:''}`;
  }
  function detail(r){
    if(!r)return '<p class="notice error">No encontramos la operación.</p>';
    const label=viewStatus(r),snap=r.snapshot,actions=admin?`${!snap?button('Editar productos','edit',false,`data-id="${r.id}"`)+button('Publicar presupuesto','publish',true,`data-id="${r.id}"`):button('Confirmar sin cobrar','confirm',true,`data-id="${r.id}"`)+button('Registrar pago','payment',false,`data-id="${r.id}"`)+button('Preparación','stage',false,`data-id="${r.id}"`)}${snap&&!paid(r)&&r.commercial==='open'?button('Nueva versión','revision',false,`data-id="${r.id}"`):''}${expired(r)?button('Recotizar','requote',false,`data-id="${r.id}"`):''}`:`${snap&&r.commercial==='open'&&!r.canRequote?button('Confirmar cotización sin pagar','accept',true,`data-id="${r.id}"`):''}${r.canRequote?button('Recotizar','requote',true,`data-id="${r.id}"`):''}${r.snapshot&&!r.canRequote&&r.stage!=='Entregado'?button('Informar pago','report-payment',false,`data-order="${r.id}"`):''}`;
    const paymentRows=r.payments.map(p=>`<tr><td>${date(p.date)}</td><td>${money(p.usd)}${p.reversedAt?' · Revertido':''}<small>${p.receiptId?'Aplicación de un cobro en '+esc(p.currency):money(p.amount,p.currency)+' recibidos'}</small></td><td>${esc(p.method)}</td>${admin?`<td>${esc(p.reference)}</td>`:''}</tr>`).join('');
    const contact=admin?r.contact:profile,phone=state.settings.whatsapp;
    const whatsapp=phone?`https://wa.me/${phone}?text=${encodeURIComponent(`Hola, consulto por mi presupuesto #${r.number}. ${money(snap?.usd??total(r))}.`)}`:null;
    return `<a href="#/${admin?'operaciones':'pedidos'}">Volver a ${admin?'operaciones':'mis pedidos'}</a>`+head(`${snap?'Presupuesto':'Solicitud'} #${r.number}`,`Creada el ${date(r.created)}`,['cancelled','closed'].includes(r.commercial)?'':actions)+`${badge(label)}${!admin&&r.snapshot?countdown(r):''}${r.snapshot?badge(paymentState(r)):''}${r.lines.some(l=>l.stock===0)?'<p class="notice">Se solicitaron productos agotados en nuestro stock, su cotización puede ser modificada.</p>':''}<div class="grid" style="margin-top:20px"><div class="stack">${card('Productos de la solicitud',`<div class="table-wrap"><table><thead><tr><th>Producto</th><th>Cantidad</th><th>Unitario USD</th><th>Subtotal</th></tr></thead><tbody>${(snap?.lines||r.lines).map(l=>`<tr><td>${productLabel(l)}</td><td>${l.qty}</td><td>${money(l.unit)}</td><td>${money(l.unit*l.qty)}</td></tr>`).join('')}</tbody></table></div><p class="price">${money(snap?.usd??total(r))}</p><p class="muted">Precios sin impuestos. Envío y personalización se cotizan aparte.</p><details><summary>Información de la solicitud</summary><p>Personalización: ${esc(r.personalization)}</p><p>Medio de pago preferido: ${esc(r.method)}</p><p>${esc(r.message)}</p>${r.source?`<a href="#/operaciones/${r.source}">Ver solicitud de origen</a>`:''}</details>`)}<a class="button" href="#/cuenta${admin?'?cliente='+r.customer:''}">Ver estado de cuenta</a>${chargesCard(r)}${card('Pagos externos',paymentRows?`<div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Aplicado USD</th><th>Medio</th>${admin?'<th>Referencia interna</th>':''}</tr></thead><tbody>${paymentRows}</tbody></table></div>`:'<p class="muted">No hay pagos registrados.</p>')}${card('Historial',`<ol class="timeline">${r.history.slice().reverse().map(e=>`<li>${esc(e.text)}<small>${date(e.date)}${admin?' · '+esc(e.actor):''}</small></li>`).join('')}</ol>`)}${admin?card('Versiones',r.versions.map(v=>`<p>Versión ${v.version} · ${date(v.issued)} · ${money(v.usd)} · ${money(v.ars,'ARS')} ARS</p>`).join('')||'<p class="muted">Todavía no hay versiones publicadas.</p>')+card('Notas internas',`<p class="muted">Solo el equipo</p>${r.notes.map(n=>`<p>${esc(n.text)}<br><small>${date(n.date)} · ${esc(n.actor)}</small></p>`).join('')}<form data-form="note" data-id="${r.id}"><label>Nueva nota interna<textarea name="text" maxlength="2000" required></textarea></label><button class="button" style="margin-top:12px">Agregar nota</button></form>`):''}</div><aside class="stack">${card(snap?'Presupuesto publicado':'Resumen estimado',`<p class="price">${money(snap?.usd??total(r))}</p><p class="num">${snap?money(snap.ars,'ARS')+' ARS':'Sujeto a revisión'}</p>${snap?`<div class="summary-row"><span>Dólar fijado</span><strong>$ ${number(snap.rate)}</strong></div><div class="summary-row"><span>Vigencia</span><span>${esc(TERMS.find(([t])=>t===snap.terms)?.[1]||snap.terms)}</span></div><p>Vence: ${date(snap.due)}</p><p>Pagado: ${money(admin?paid(r):r.paid)}</p><p>Saldo: ${money(admin?balance(r):r.balance)}</p>`:'<p>La vigencia comienza al publicar el presupuesto.</p>'}<p>Preparación: ${esc(r.stage)}</p>${whatsapp?`<a class="button primary" href="${esc(whatsapp)}" target="_blank" rel="noopener">Hablar con Comprabox</a>`:'<p class="muted">El equipo debe configurar el WhatsApp de contacto.</p>'}<p class="muted">La confirmación comercial y el pago son acciones diferentes.</p>`)}${card(admin?'Cliente':'Tus datos',`<strong>${esc(contact?.company||contact?.name||'')}</strong><p>${esc(contact?.name||'')}</p><p>${esc(contact?.email||'')}</p><p>${esc(contact?.phone||'')}</p><p>${esc(contact?.province||'')}</p>`)}${admin&&r.commercial==='open'?card('Seguimiento',`<div class="actions">${button('Cancelar operación','cancel',false,`data-id="${r.id}"`)}${button('Finalizar seguimiento','finish',false,`data-id="${r.id}"`)}</div>`):''}</aside></div>`;
  }
  const groupedQty=p=>Object.entries(selection).reduce((sum,[id,q])=>sum+(productIndex.get(id)?.productId===p.productId?q:0),0);
  function productAmount(p,qty=1){const amount=unitPrice(p,Math.max(3,groupedQty(p)))*qty;return admin?money(amount):state.rate.value?money(Math.round(amount*state.rate.value),'ARS'):'Sin tasa';}
  function quickRow(p){
    const qty=selection[p.id]||0;
    if(!admin)return `<article class="product-tile quote-cart-row"><div class="quote-cart-product">${p.image?`<img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy">`:`<span class="quote-cart-placeholder">${icon('operaciones')}</span>`}<div><h2>${esc(p.name)}</h2><p class="muted">${p.variant?esc(p.variant)+' · ':''}SKU: ${esc(p.sku||'Sin SKU')}</p>${p.pricingReady?`<p data-product-price="${p.id}">${productAmount(p)}</p>`:'<p class="notice">Faltan datos para cotizar este producto.</p>'}${p.stock===0?badge('Stock cero'):''}</div></div>${p.pricingReady?`<div class="quote-cart-quantity"><div class="quote-stepper">${button('−','quantity-minus',false,`data-variant="${p.id}" aria-label="Restar una unidad de ${esc(p.name)}"`)}<input type="number" min="0" max="1000000" step="1" data-selection="${p.id}" value="${qty}" aria-label="Cantidad de ${esc(p.name+' '+p.variant)}">${button('+','quantity-plus',false,`data-variant="${p.id}" aria-label="Sumar una unidad de ${esc(p.name)}"`)}</div>${button(icon('trash'),'selection-remove',false,`data-variant="${p.id}" aria-label="Quitar ${esc(p.name)} de la selección"`)}</div><p class="quote-cart-total" data-line-total="${p.id}">${productAmount(p,qty)}</p>`:''}</article>`;
    return `<article class="card product-tile">${p.image?`<img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy">`:''}<h2>${esc(p.name)}</h2><p class="muted">${esc(p.variant)} · ${esc(p.sku)}</p><p>${p.stock===0?badge('Stock cero'):'Disponibilidad sujeta a revisión'}</p><p class="muted">${p.box||'Sin dato'} unidades por caja</p>${p.pricingReady?`<p class="price" data-product-price="${p.id}">${productAmount(p)}</p><label>Cantidad<input type="number" min="0" max="1000000" step="1" data-selection="${p.id}" value="${qty}" aria-label="Cantidad de ${esc(p.name+' '+p.variant)}"></label>`:'<p class="notice">Faltan datos para calcular los escalones. El equipo debe completar caja y recargos.</p>'}</article>`;
  }
  function selectionSummary(){
    let usd=0,ars=0,complete=true,arsComplete=true;
    const rate=Number.isFinite(state.rate.value)&&state.rate.value>0?state.rate.value:null;
    const entries=Object.entries(selection).filter(([,qty])=>Number.isSafeInteger(qty)&&qty>0).map(([id,qty])=>{
      const p=productIndex.get(id);let amount=null;
      if(p?.pricingReady){
        const unit=unitPrice(p,Math.max(3,groupedQty(p))),line=unit*qty;
        if(Number.isSafeInteger(line)&&Number.isSafeInteger(usd+line)){
          amount=line;usd+=line;
          const converted=rate===null?null:Math.round(unit*rate)*qty;
          if(converted!==null&&Number.isSafeInteger(converted)&&Number.isSafeInteger(ars+converted))ars+=converted;else arsComplete=false;
        }else complete=false;
      }else complete=false;
      return {id,qty,p,amount};
    });
    if(!complete)arsComplete=false;
    const lines=entries.map(({id,qty,p,amount})=>{
      const name=p?(p.sku||'Sin SKU'):'Producto por verificar';
      return `<li class="selection-item"><span class="selection-item-label" title="${esc(name)}">${qty} × ${esc(name)}</span><span class="selection-item-amount">${amount===null?'A revisar':money(amount)}</span>${amount===null?button(icon('trash'),'selection-remove',false,`data-variant="${esc(id)}" aria-label="Quitar ${esc(name)} de la selección"`):''}</li>`;
    }).join('');
    return `<header class="selection-head"><h2>Tu selección</h2>${icon('bag')}</header><div class="selection-content"><p class="sr-only" data-selection-total>${entries.reduce((n,l)=>n+l.qty,0)} unidades seleccionadas.</p>${entries.length?`<ul class="selection-items">${lines}</ul>`:'<div class="selection-empty">Tu próxima cotización empieza con un producto.</div>'}<div class="selection-totals"><p class="selection-total-label">Total estimado</p><p class="selection-amount" data-summary-usd>${complete?money(usd):'Importe a revisar'}</p><p class="selection-ars" data-summary-ars>${rate===null?'Sin tasa vigente':arsComplete?money(ars,'ARS')+' ARS aprox.':'Importe en ARS a revisar'}</p></div><div class="selection-rate"><span>${state.rate.fallback?'Dólar de respaldo':'Blue de referencia'}</span><span data-summary-rate>${rate===null?'Sin tasa':money(Math.round(rate*100),'ARS')}</span></div>${button('Revisar solicitud','review',true,entries.length?'':'disabled')}<p class="selection-disclaimer">El presupuesto final lo revisa Comprabox. No se realiza ningún pago en la web.</p></div>`;
  }
  function quickSummary(){return admin?`<aside class="card card-body quick-summary" style="margin-top:22px"><h2>Tu selección</h2><p data-selection-total>${Object.values(selection).reduce((a,b)=>a+b,0)} unidades seleccionadas.</p><p class="muted">La revisión verificará precios, dólar y disponibilidad en el servidor.</p>${button('Revisar solicitud','review',true)}</aside>`:`<aside class="card quick-summary customer-selection" data-customer-selection>${selectionSummary()}</aside>`;}
  function quickQuotePage(query){
    return head('Cotización rápida',admin?'Elegí productos y cantidades para preparar tu presupuesto. Mínimo de 3 unidades por producto.':'')+rateNotice()+`<form class="toolbar" data-form="catalog-search"><input type="search" name="q" aria-label="Buscar productos" value="${esc(query.get('q')||'')}" placeholder="Buscar por producto o SKU…">${admin?'':`<input type="hidden" name="collection" value="${esc(ui.collection)}"><div class="collection-filters" role="group" aria-label="Filtrar por colección">${[{id:'',title:'Todas'},...(collections||[])].map(c=>button(esc(c.title),'collection',false,`data-collection="${esc(c.id)}" aria-pressed="${c.id===ui.collection}"`)).join('')}</div>`}</form>${admin?`<label>Cliente de Shopify<select data-selected-client>${options([['','Seleccioná un cliente'],...clients.map(c=>[c.id,c.company?`${c.company} · ${c.name}`:c.name])],ui.customer||'')}</select></label>`:''}<div class="quick-layout"><div class="quote-product-list">${!admin?'<div class="quote-cart-head"><span>Producto</span><span>Cantidad</span><span>Subtotal</span></div>':''}<div class="product-grid ${admin?'':'quote-cart-list'}" style="margin-top:20px">${products.map(quickRow).join('')||'<p class="empty">No hay productos para esta búsqueda.</p>'}</div>${productNext?button('Cargar más productos','more-products'):''}</div>${quickSummary()}</div>`;
  }
  const ui={customer:'',search:'',collection:'',clientSearch:''};
  function clientsPage(){return head('Clientes','Datos reales de Shopify; la gestión conserva el contacto de cada solicitud.')+`<form class="toolbar" data-form="clients-search"><input name="q" type="search" placeholder="Buscar un cliente…" aria-label="Buscar clientes" value="${esc(ui.clientSearch)}"></form><section class="card table-wrap"><table><thead><tr><th>Cliente</th><th>Contacto</th><th>Provincia</th><th>Acciones</th></tr></thead><tbody>${clients.map(c=>`<tr><td>${esc(c.company||c.name)}<small>${esc(c.company?c.name:'')}</small></td><td>${esc(c.email)}<small>${esc(c.phone)}</small></td><td>${esc(c.province)}</td><td><a href="#/operaciones?q=${encodeURIComponent(c.name)}">Ver operaciones</a> ${button('Editar datos','edit-client',false,`data-customer="${c.id}"`)} <a href="#/cuenta?cliente=${c.id}">Estado de cuenta</a></td></tr>`).join('')}</tbody></table></section>${clientNext?button('Cargar más clientes','more-clients'):''}`;}
  function paymentsPage(){const rows=state.records.flatMap(r=>r.payments.map(p=>({...p,r}))).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));return head('Pagos','Registro de cobros realizados fuera de la web. No ejecuta transacciones.')+card('Movimientos de las operaciones cargadas',rows.length?`<div class="table-wrap"><table><thead><tr><th>Operación</th><th>Fecha</th><th>Importe</th><th>Equivalente USD</th><th>Referencia interna</th></tr></thead><tbody>${rows.map(p=>`<tr><td><a href="#/operaciones/${p.r.id}">#${p.r.number}</a></td><td>${date(p.date)}</td><td>${money(p.amount,p.currency)} ${p.currency}</td><td>${money(p.usd)}</td><td>${esc(p.reference)}</td></tr>`).join('')}</tbody></table></div>`:'<p>No hay pagos registrados.</p>');}
  function settingsPage(){return head('Ajustes','El dólar de respaldo no modifica presupuestos ya publicados.')+card('Condiciones de Comprabox',`<form data-form="settings"><div class="fields"><label>Dólar de respaldo (ARS por USD)<input name="fallbackRate" type="number" min="0.01" step="0.01" value="${state.settings.fallbackRate||''}"><small class="muted">Se usa después de dos horas sin una tasa válida.</small></label><label>WhatsApp de Comprabox<input name="whatsapp" inputmode="numeric" value="${esc(state.settings.whatsapp)}" placeholder="5491112345678"></label><label>Vigencia predeterminada<select name="defaultTerms">${options(TERMS.filter(([v])=>!['RECEIPT','FULFILLMENT'].includes(v)),state.settings.defaultTerms)}</select></label></div><p class="notice">Bluelytics se consulta con caché compartida de un minuto. Entre una y dos horas se conserva la última tasa con aviso.</p><p data-form-error class="notice error" hidden></p><button class="button primary">Guardar ajustes</button></form>`);}
  function addressSummary(a){return `<strong>${esc(a.label)}</strong>${a.isDefault?badge('Principal'):''}<p>${esc(a.recipient)}<br>${esc(a.address1)}${a.address2?'<br>'+esc(a.address2):''}<br>${esc(a.city)}, ${esc(a.province)} · ${esc(a.postalCode)}<br>${esc(a.country)}</p>${a.phone?'<p>'+esc(a.phone)+'</p>':''}${a.instructions?'<p class="muted">'+esc(a.instructions)+'</p>':''}`;}
  function profilePage(){const p=profile||{};return head('Mi perfil','Tus datos acompañan las nuevas solicitudes.',button('Informar un pago','report-payment',true))+card('Datos para cotizar',`<div class="fields">${[['Nombre',`${p.firstName||''} ${p.lastName||''}`],['Email',p.email],['WhatsApp',p.phone],['Provincia',p.province],['Empresa / Negocio',p.company||'Sin informar'],['CUIT',p.cuit||'Sin informar']].map(([l,v])=>`<div><p class="muted">${l}</p><strong>${esc(v)}</strong></div>`).join('')}</div><div class="actions" style="margin-top:22px">${button('Editar mis datos','profile',true)}</div>`)+card('Direcciones de entrega',`<div class="address-grid">${(p.deliveryAddresses||[]).map(a=>`<article class="address-card">${addressSummary(a)}<div class="actions">${button('Editar','address-edit',false,`data-address="${a.id}"`)}${!a.isDefault?button('Marcar principal','address-default',false,`data-address="${a.id}"`):''}${button('Eliminar','address-delete',false,`data-address="${a.id}"`)}</div></article>`).join('')||'<p class="muted">Todavía no registraste direcciones de entrega.</p>'}</div><div class="actions" style="margin-top:18px">${button('Agregar dirección','address-add',true)}</div>`)+reportsCard(account?.reports||[]);}
  async function render(preserveFocus=false){
    const version=++renderVersion,hash=location.hash,isCurrent=()=>version===renderVersion&&hash===location.hash;
    const {page,id,query}=route();try{
      if(!admin&&loadedStateFilter!==stateFilter())await load();
      let content;
      if(id&&page==='operaciones'){if(!record(id)){const result=await api('/record?id='+encodeURIComponent(id));state.records.push(result.record);}content=detail(record(id));}
      else if(page==='inicio')content=admin?dashboard():customerDashboard();
      else if(['operaciones','pedidos'].includes(page))content=operationList(query);
      else if(page==='cotizar'){
        ui.search=query.get('q')||'';ui.collection=admin?'':query.get('collection')||'';
        if(catalogSearch!==ui.search||catalogCollection!==ui.collection)await catalog(ui.search,false,isCurrent,ui.collection);
        if(!admin)await hydrateSelection(isCurrent);
        if(!admin&&collections===null){const data=await api('/collections');if(isCurrent())collections=data.collections;}
        if(admin&&clientsSearch!=='')await loadClients('',false,isCurrent);content=quickQuotePage(query);
      }
      else if(page==='clientes'&&admin){ui.clientSearch=query.get('q')||'';if(clientsSearch!==ui.clientSearch)await loadClients(ui.clientSearch,false,isCurrent);content=clientsPage();}
      else if(page==='pagos'&&admin){paymentReports=(await api('/payment-reports')).reports;content=paymentsPage()+reportsCard(paymentReports);}
      else if(page==='cuenta'){accountCustomer=admin?query.get('cliente')||'':root.dataset.customer;if(accountCustomer){account=(await api('/account'+(admin?'?customer='+accountCustomer:''))).account;content=accountPage();}else content=head('Estado de cuenta','Elegí un cliente desde Clientes.');}
      else if(page==='ajustes'&&admin)content=settingsPage();
      else if(page==='perfil'&&!admin)content=profilePage();
      else content=head('Página no encontrada','Elegí una sección del menú.');
      if(!isCurrent())return;
      const active=document.activeElement,form=active?.form?.dataset.form;
      const focusSelector=active?.matches('[data-action="collection"]')?`[data-action="collection"][data-collection="${active.dataset.collection}"]`:filterForms.has(form)?`[data-form="${form}"] [name="${active.name}"]`:active?.matches('[data-selection]')?`[data-selection="${active.dataset.selection}"]`:active?.matches('[data-selected-client]')?'[data-selected-client]':null;
      const focus=preserveFocus&&app.contains(active)&&focusSelector?{selector:focusSelector,start:active.selectionStart,end:active.selectionEnd}:null;
      app.innerHTML=frame(content,page);tickCountdowns();
      if(focus){const input=app.querySelector(focus.selector);input?.focus({preventScroll:true});if(input&&typeof focus.start==='number')input.setSelectionRange(focus.start,focus.end);}
      else if(!preserveFocus)app.querySelector('h1')?.focus({preventScroll:true});
    }catch(e){if(isCurrent())app.innerHTML=frame(`<p class="notice error" role="alert">${esc(e.message)}</p>${button('Volver a intentar','refresh',true)}`,page);}
  }
  function openModal(title,body,action='submit',label='Guardar',form='action',extra=''){
    modal.innerHTML=`<form data-form="${form}" data-command-id="${crypto.randomUUID()}" ${extra}><header class="modal-head"><h2 id="management-modal-title">${esc(title)}</h2>${button('Cerrar','close')}</header><div class="modal-body">${body}<p data-form-error class="notice error" role="alert" hidden></p></div><footer class="modal-foot">${button('Volver','close')}<button class="button primary" ${action==='submit'?'type="submit"':`type="button" data-action="${action}"`}>${label}</button></footer></form>`;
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
  async function saveAddresses(deliveryAddresses){
    const {firstName,lastName,email,company,cuit,province,phone,version,csrf:profileCsrf}=profile;
    const result=await api('',{firstName,lastName,email,company,cuit,province,phone,version,csrf:profileCsrf,deliveryAddresses},root.dataset.profile);profile=result.profile;
  }
  function addressModal(a={}){
    const fields=[['label','Nombre de la dirección',a.label||'',true],['recipient','Destinatario',a.recipient||`${profile.firstName} ${profile.lastName||''}`.trim(),true],['address1','Calle y número',a.address1||'',true],['address2','Piso, departamento u oficina (opcional)',a.address2||'',false],['city','Localidad',a.city||'',true],['province','Provincia / Estado',a.province||profile.province||'',true],['postalCode','Código postal',a.postalCode||'',true],['country','País',a.country||'Argentina',true],['phone','Teléfono de entrega (opcional)',a.phone||profile.phone||'',false],['instructions','Indicaciones para la entrega (opcional)',a.instructions||'',false]];
    openModal(a.id?'Editar dirección':'Agregar dirección',`<div class="fields">${fields.map(([name,label,value,required])=>`<label>${label}<input name="${name}" value="${esc(value)}" maxlength="200" ${required?'required':''}></label>`).join('')}<label class="checkbox-field span2"><input type="checkbox" name="isDefault" ${a.isDefault||!profile.deliveryAddresses?.length?'checked':''}>Dirección principal</label></div>`,'submit','Guardar dirección','address',`data-address="${a.id||''}"`);
  }
  function commandModal(action,r){
    let body='',label='Guardar';
    if(action==='edit'){ui.editLines=structuredClone(r.lines);body=`<p>Los ajustes se aplican únicamente a esta solicitud.</p><div class="table-wrap"><table><thead><tr><th>Producto</th><th>Cantidad</th><th>Unitario USD</th></tr></thead><tbody data-edit-rows>${editRows()}</tbody></table></div><div class="toolbar"><label>Agregar variante<select data-add-variant>${options(products.filter(p=>p.pricingReady).map(p=>[p.id,p.name+' '+p.variant]),'')}</select></label>${button('Agregar producto','add-line')}</div>`;}
    if(action==='publish'){body=`${rateNotice()}<p>Se fijará la tasa vigente al publicar. Los pagos dentro del plazo conservan esa referencia; el plazo no se reinicia con pagos parciales.</p><label>Condición<select name="terms">${options(TERMS.filter(([v])=>!['RECEIPT','FULFILLMENT'].includes(v)),state.settings.defaultTerms)}</select></label><label>Fecha fija, si corresponde<input name="fixed" type="datetime-local"></label>`;label='Publicar presupuesto';}
    if(action==='confirm'||action==='accept'){body='<p>Confirmar expresa el acuerdo comercial. No registra un pago ni reinicia el vencimiento.</p>';label='Confirmar sin pagar';}
    if(action==='payment')body=`<p>Pago del pedido dentro de su vigencia. Fuera de plazo usá su estado de cuenta. Saldo: ${money(balance(r))} USD.</p><div class="fields"><label>Importe<input name="amount" type="number" min="0.01" step="0.01" required></label><label>Medio<select name="method">${options(METHODS.map(v=>[v,v]),r.method)}</select></label><label>Moneda<select name="currency">${options(['ARS','USD','USDT'].map(v=>[v,v]),r.method.includes('pesos')?'ARS':r.method.includes('USDT')?'USDT':'USD')}</select></label><label>Fecha<input name="date" type="datetime-local" step="0.001" required value="${new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,23)}"></label><label>Referencia interna<input name="reference" maxlength="200"></label><label>Nota interna<input name="note" maxlength="1000"></label></div><label class="checkbox-field"><input type="checkbox" name="inValidity">Pago realizado en vigencia de presupuesto</label><label>Motivo de acreditación en vigencia<input name="reason" maxlength="500"></label>`;
    if(action==='adjust')body=`<p>El envío y los cargos adicionales se pagan aparte. Los descuentos reducen los productos en USD.</p><div class="fields"><label>Concepto<select name="kind">${options([['shipping','Envío'],['personalization','Personalización'],['tax','Impuestos'],['discount','Descuento']], 'shipping')}</select></label><label>Importe<input name="amount" type="number" min="0.01" step="0.01" required></label><label>Moneda<select name="currency" disabled>${options([['ARS','ARS'],['USD','USD']],'ARS')}</select></label><label>Motivo<input name="reason" maxlength="500" required></label></div>`;
    if(action==='stage')body=`<label>Preparación y entrega<select name="stage">${options(STAGES.map(v=>[v,v]),r.stage)}</select></label><label class="checkbox-field"><input type="checkbox" name="allowDebt">Autorizo la entrega con saldo pendiente</label>`;
    if(action==='cancel')body='<label>Motivo<textarea name="reason" maxlength="1000" required></textarea></label>';
    if(action==='finish')body='<p>Finalizar conserva el saldo y la preparación actuales. No registra un pago ni una entrega.</p>';
    if(action==='revision')body='<p>La versión publicada se conserva en el historial. La nueva versión deberá revisarse y publicarse de nuevo.</p>';
    openModal({edit:'Revisar productos',publish:'Publicar presupuesto',confirm:'Confirmación comercial',accept:'Confirmar cotización',payment:'Registrar pago externo',stage:'Preparación y entrega',cancel:'Cancelar operación',finish:'Finalizar seguimiento',revision:'Crear nueva versión',adjust:'Cargos y descuentos'}[action],body,'submit',label,'command',`data-id="${r.id}" data-command="${action}"`);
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
      if(['account-payment','report-payment','apply-credit','request-credit'].includes(action)){
        if(!admin){account=state.account;accountCustomer=root.dataset.customer;}
        paymentModal(action,null,el.dataset.order);return;
      }
      if(action==='payment-file'){
        const file=await api('/payment-file?id='+el.dataset.report),raw=atob(file.data),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:file.type}));
        const link=document.createElement('a');link.href=url;link.download=file.name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;
      }
      if(['approve-report','reject-report'].includes(action)){
        const report=[...paymentReports,...(account?.reports||[])].find(p=>p.id===el.dataset.report);if(!report)throw new Error('Actualizá la lista de pagos.');
        accountCustomer=report.customer;account=(await api('/account?customer='+accountCustomer)).account;ui.creditDate=new Date().toISOString();ui.paymentReport=report;ui.paymentAccountVersion=account.version;
        if(action==='approve-report')paymentModal(action,report);
        else openModal('Rechazar pago informado','<label>Motivo visible para el cliente<textarea name="reason" maxlength="1000" required></textarea></label>','submit','Rechazar aviso','ledger',`data-command="${action}"`);return;
      }
      if(action==='reverse-payment'){
        ui.paymentReceipt=el.dataset.receipt;ui.paymentAccountVersion=account.version;
        openModal('Revertir registro de pago','<p>Esta corrección restaura los saldos y conserva el registro original. No devuelve dinero.</p><label>Motivo<textarea name="reason" maxlength="1000" required></textarea></label>','submit','Revertir registro','ledger',`data-command="${action}"`);return;
      }

      if(['quantity-plus','quantity-minus','selection-remove'].includes(action)){
        const input=$(`[data-selection="${el.dataset.variant}"]`);if(!input){if(action==='selection-remove')updateSelection({value:'0',dataset:{selection:el.dataset.variant}});return;}
        const current=Number(input.value)||0;input.value=String(action==='selection-remove'?0:Math.max(0,Math.min(1000000,current+(action==='quantity-plus'?1:-1))));updateSelection(input);return;
      }
      if(action==='address-add'){addressModal();return;}
      if(action==='address-edit'){addressModal(profile.deliveryAddresses.find(a=>a.id===el.dataset.address));return;}
      if(action==='address-delete'){openModal('Eliminar dirección','<p>Se quitará esta dirección de tu perfil.</p>','submit','Eliminar dirección','address-remove',`data-address="${el.dataset.address}"`);return;}
      if(action==='address-default'){
        busy=true;try{await saveAddresses(profile.deliveryAddresses.map(a=>({...a,isDefault:a.id===el.dataset.address})));await render();toast('Dirección principal actualizada.');}finally{busy=false;}return;
      }

      if(action==='refresh'){await load();await render();return;}
      if(action==='more'){await load(true);await render();return;}
      if(action==='collection'){const form=el.closest('form');form.elements.collection.value=el.dataset.collection;scheduleFilter(form,0);return;}
      if(action==='more-products'){const hash=location.hash,version=filterVersion,isCurrent=()=>hash===location.hash&&version===filterVersion;await catalog(ui.search,true,isCurrent,ui.collection);if(isCurrent())await render(true);return;}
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
    root.querySelectorAll('[data-product-price]').forEach(node=>{const p=productIndex.get(node.dataset.productPrice);if(p)node.textContent=productAmount(p);});
    root.querySelectorAll('[data-line-total]').forEach(node=>{const p=productIndex.get(node.dataset.lineTotal);if(p)node.textContent=productAmount(p,selection[p.id]||0);});
    const summary=$('[data-customer-selection]');if(summary)summary.innerHTML=selectionSummary();
  }
  // A generation changes as soon as typing resumes, so older responses cannot
  // replace newer text or results while the next search is still debouncing.
  function scheduleFilter(form,delay=250){
    clearTimeout(filterTimer);const version=++filterVersion;
    if(!delay){applyFilter(form,version);return;}
    filterTimer=setTimeout(()=>applyFilter(form,version),delay);
  }
  async function applyFilter(form,version){
    if(!form.isConnected)return;
    const hash=location.hash,isCurrent=()=>version===filterVersion&&hash===location.hash;
    const kind=form.dataset.form,values=new URLSearchParams(new FormData(form));
    const q=values.get('q')||'';
    let page=route().page;
    try{
      if(kind==='catalog-search'){const collection=values.get('collection')||'';await catalog(q,false,isCurrent,collection);if(!isCurrent())return;ui.search=q;ui.collection=collection;}
      else if(kind==='clients-search'){await loadClients(q,false,isCurrent);if(!isCurrent())return;ui.clientSearch=q;}
      else{
        page=admin?'operaciones':'pedidos';
        if(kind==='search'&&route().page===page){const current=route().query;current.set('q',q);for(const [key,value]of current)values.set(key,value);}
      }
      if(!isCurrent())return;
      history.replaceState(history.state,'',`#/${page}?${values}`);
      await render(true);
    }catch(error){if(isCurrent())toast(error.message);}
  }
  root.addEventListener('input',e=>{
    if(e.target.matches('[data-selection]'))updateSelection(e.target);
    if(filterForms.has(e.target.form?.dataset.form)){
      if(e.isComposing){clearTimeout(filterTimer);filterVersion++;}else scheduleFilter(e.target.form);
    }
  });
  root.addEventListener('compositionend',e=>{if(filterForms.has(e.target.form?.dataset.form))scheduleFilter(e.target.form);});
  root.addEventListener('change',e=>{
    if(e.target.name==='kind'&&e.target.form?.dataset.command==='adjust'){const currency=e.target.form.elements.currency;currency.disabled=['shipping','discount'].includes(e.target.value);if(currency.disabled)currency.value=e.target.value==='discount'?'USD':'ARS';}
    if(e.target.matches('[data-charge]')){const input=e.target,r=record(input.dataset.order);if(busy)return;busy=true;command(r,'charge-paid',{charge:input.dataset.charge,paid:input.checked}).then(()=>render(true)).catch(error=>{input.checked=!input.checked;toast(error.message);}).finally(()=>{busy=false;});return;}
    if(e.target.matches('select')&&filterForms.has(e.target.form?.dataset.form))scheduleFilter(e.target.form,0);
    if(e.target.matches('[data-selected-client]'))ui.customer=e.target.value;
    if(e.target.matches('[data-selection]')){
      updateSelection(e.target);
    }
    if(e.target.name==='method'&&modal.querySelector('[name="currency"]'))modal.querySelector('[name="currency"]').value=e.target.value.includes('pesos')?'ARS':e.target.value.includes('USDT')?'USDT':'USD';
  });
  root.addEventListener('submit',async e=>{
    const form=e.target,kind=form.dataset.form;if(!kind)return;e.preventDefault();
    if(filterForms.has(kind)){scheduleFilter(form,0);return;}if(busy)return;
    busy=true;const values=Object.fromEntries(new FormData(form)),submit=form.querySelector('button[type="submit"],button:not([type])');if(submit)submit.disabled=true;
    const errorNode=form.querySelector('[data-form-error]');if(errorNode)errorNode.hidden=true;
    try{

      if(kind==='ledger'){
        const action=form.dataset.command,payload={...values,commandId:form.dataset.commandId,customer:accountCustomer,accountVersion:ui.paymentAccountVersion};
        if(values.date)payload.date=new Date(values.date).toISOString();
        if(ui.paymentOrders?.length)payload.orders=ui.paymentOrders;
        delete payload.receiptFile;
        if(action==='report-payment'){
          const file=form.querySelector('[name="receiptFile"]').files[0];
          if(file){if(file.size>1048576)throw new Error('El comprobante debe pesar hasta 1 MB.');payload.file=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve({name:file.name,data:String(reader.result).split(',')[1]});reader.onerror=()=>reject(new Error('No pudimos leer el comprobante.'));reader.readAsDataURL(file);});}
        }
        let endpoint=action==='report-payment'?'/payment-report':'/account-payment';
        if(action==='approve-report'||action==='reject-report'){payload.report=ui.paymentReport.id;payload.reportVersion=ui.paymentReport.version;if(action==='reject-report')endpoint='/reject-payment';}
        if(action==='apply-credit')endpoint='/apply-credit';
        if(action==='request-credit'){endpoint='/payment-report';payload.credit=true;payload.date=ui.creditDate;}
        if(action==='reverse-payment'){endpoint='/reverse-payment';payload.receipt=ui.paymentReceipt;}
        const result=await api(endpoint,payload);if(result.account)account=result.account;
        modal.close();await load();await render();toast(admin?'Estado de cuenta actualizado.':'Solicitud enviada para verificación de Comprabox.');return;
      }
      if(kind==='address'){
        const address={...values,id:form.dataset.address||crypto.randomUUID(),isDefault:!!values.isDefault};
        const addresses=(profile.deliveryAddresses||[]).filter(a=>a.id!==address.id).map(a=>({...a,isDefault:address.isDefault?false:a.isDefault}));
        addresses.push(address);await saveAddresses(addresses);modal.close();await render();toast('Dirección de entrega guardada.');return;
      }
      if(kind==='address-remove'){
        await saveAddresses(profile.deliveryAddresses.filter(a=>a.id!==form.dataset.address));modal.close();await render();toast('Dirección eliminada.');return;
      }
      if(kind==='settings'){await api('/settings',{version:state.settings.version,fallbackRate:values.fallbackRate?Number(values.fallbackRate):null,whatsapp:values.whatsapp,defaultTerms:values.defaultTerms});await load();await render();toast('Ajustes guardados.');return;}
      if(kind==='profile'){const result=await api('',{...values,email:profile.email,version:profile.version,csrf:profile.csrf},root.dataset.profile);profile=result.profile;modal.close();await render();toast('Datos guardados.');return;}
      if(kind==='staff-profile'){const p=ui.clientProfile;await api('/profile?customer='+p.customer,{...values,email:p.email,version:p.version,csrf:p.csrf});await loadClients(ui.clientSearch||'');modal.close();await render();toast('Datos del cliente guardados.');return;}
      if(kind==='note'){await command(record(form.dataset.id),'note',{text:values.text});await render();toast('Nota interna guardada.');return;}
      if(kind==='command'){
        const r=record(form.dataset.id),action=form.dataset.command;
        if(action==='edit')values.lines=ui.editLines.map(l=>({id:l.id,qty:Number(values[`qty-${l.id}`]),price:values[`price-${l.id}`]}));
        if(values.date)values.date=new Date(values.date).toISOString();if(values.fixed)values.fixed=new Date(values.fixed).toISOString();
        await command(r,action,{...values,commandId:form.dataset.commandId});modal.close();await render();toast(action==='payment'?'Pago externo registrado.':'Operación actualizada.');return;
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
  window.addEventListener('hashchange',()=>{clearTimeout(successTimer);clearTimeout(filterTimer);filterVersion++;render();});
  const countdownTimer=setInterval(tickCountdowns,1000);
  const refreshTimer=setInterval(()=>{if(!document.hidden&&!busy&&!modal.open&&!filterForms.has(document.activeElement?.form?.dataset.form)&&route().page!=='cotizar')load().then(render).catch(()=>{});},60000);
  window.addEventListener('pagehide',()=>{clearInterval(refreshTimer);clearInterval(countdownTimer);clearTimeout(filterTimer);filterVersion++;},{once:true});
  load().then(render).catch(error=>{app.innerHTML=`<div class="customer-main"><h1>Comprabox</h1><p class="notice error" role="alert">${esc(error.message)}</p>${button('Volver a intentar','refresh',true)}</div>`;});
}

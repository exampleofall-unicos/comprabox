import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { createWorker } from './bundled-worker.mjs';

export function managementFixture() {
  const sqlite=new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../../migrations/0006_management.sql',import.meta.url),'utf8'));
  sqlite.exec(readFileSync(new URL('../../migrations/0007_customer_accounts.sql',import.meta.url),'utf8'));
  sqlite.exec(readFileSync(new URL('../../migrations/0004_account_profile.sql',import.meta.url),'utf8'));
  sqlite.exec(readFileSync(new URL('../../migrations/0003_draft_requests.sql',import.meta.url),'utf8'));
  let batchQueue=Promise.resolve();
  const DB={batch(statements){const task=batchQueue.then(async()=>{sqlite.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());sqlite.exec('COMMIT');return results;}catch(e){sqlite.exec('ROLLBACK');throw e;}});batchQueue=task.catch(()=>{});return task;},prepare(sql){let values=[];const statement={bind(...args){values=args;return statement;},async first(){return sqlite.prepare(sql).get(...values)||null;},async all(){return {results:sqlite.prepare(sql).all(...values)};},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...values).changes)}};}};return statement;}};
  const env={DB,SHOPIFY_SHOP:'test.myshopify.com',SHOPIFY_API_SECRET:'local-management-test',SHOPIFY_CLIENT_ID:'local-client',SHOPIFY_PUBLICATION_ID:'gid://shopify/Publication/1',MANAGEMENT_ENABLED:'true',QUOTE_ENABLED:'true'};
  const native={id:'gid://shopify/Customer/42',firstName:'Cliente',lastName:'Prueba',displayName:'Cliente Prueba',updatedAt:'2026-12-09T10:00:00Z',defaultEmailAddress:{emailAddress:'cliente@example.com'},defaultPhoneNumber:{phoneNumber:'+5491112345678'},defaultAddress:{company:'Comercio',province:'Buenos Aires'},quoteProfile:null};
  const variants=[{id:'gid://shopify/ProductVariant/123',title:'Negro',sku:'TER-NEG',price:'10.00',inventoryQuantity:0,product:{id:'gid://shopify/Product/1',title:'Termo',handle:'termo',productType:'Termos',status:'ACTIVE',publishedOnPublication:true,box:{value:'35'},quarter:{value:'2.00'},half:{value:'1.00'}}}];
  const collections=[{id:'gid://shopify/Collection/10',title:'Termos',handle:'termos',publishedOnPublication:true},{id:'gid://shopify/Collection/20',title:'Vasos',handle:'vasos',publishedOnPublication:true},{id:'gid://shopify/Collection/30',title:'Catálogo',handle:'catalogo',publishedOnPublication:true}];
  const calls=[];let rate=1500,failRate=false;
  const api={staffScopes:new Set(['read_products','read_customers','write_draft_orders','write_customers']),staffId:'7',
    authorizeStaff:async()=>{},fetch:async()=>{if(failRate)throw new Error('Offline');return Response.json({blue:{value_sell:rate}});},
    graphql:async(query,variables)=>{
      calls.push({query,variables});
      if(query.includes('ManagementVariants'))return {shop:{currencyCode:'USD'},nodes:variables.ids.map(id=>structuredClone(variants.find(v=>v.id===id)||null))};
      if(query.includes('ManagementCollections'))return {collections:{nodes:structuredClone(collections),pageInfo:{hasNextPage:false}}};
      if(query.includes('ManagementCatalog'))return {shop:{currencyCode:'USD'},productVariants:{nodes:structuredClone(variants),pageInfo:{hasNextPage:false}}};
      if(query.includes('ManagementCustomers'))return {customers:{nodes:[structuredClone(native)],pageInfo:{hasNextPage:false}}};
      if(query.includes('ManagementCustomer')||query.includes('CompraboxAccountProfile'))return {customer:structuredClone(native)};
      if(query.includes('CompraboxSaveAccountProfile')){Object.assign(native,{firstName:variables.input.firstName,lastName:variables.input.lastName,quoteProfile:{id:'gid://shopify/Metafield/1',value:variables.input.metafields[0].value}});return {customerUpdate:{customer:structuredClone(native),userErrors:[]}};}
      throw new Error('Unexpected Shopify query');
    }};
  const worker=createWorker(()=>api);
  function signedURL(path,customer='42') {
    const url=new URL(`https://worker.example/proxy/account${path}`);
    for(const [k,v]of Object.entries({shop:env.SHOPIFY_SHOP,logged_in_customer_id:customer,path_prefix:'/apps/comprabox-quotes',timestamp:String(Math.floor(Date.now()/1000))}))url.searchParams.set(k,v);
    url.searchParams.set('signature',createHmac('sha256',env.SHOPIFY_API_SECRET).update([...url.searchParams].map(([k,v])=>`${k}=${v}`).sort().join('')).digest('hex'));return url;
  }
  const jwt=()=>{
    const value=[{alg:'HS256'},{aud:env.SHOPIFY_CLIENT_ID,dest:`https://${env.SHOPIFY_SHOP}`,iss:`https://${env.SHOPIFY_SHOP}/admin`,sub:'7',nbf:Math.floor(Date.now()/1000)-5,exp:Math.floor(Date.now()/1000)+60}].map(x=>Buffer.from(JSON.stringify(x)).toString('base64url')).join('.');return value+'.'+createHmac('sha256',env.SHOPIFY_API_SECRET).update(value).digest('base64url');
  };
  async function call(path,body,{admin=false,customer='42',auth=true}={}){
    const url=admin?new URL('https://worker.example/api/admin/management'+path):signedURL('/management'+path,customer);
    const headers={...(body?{'Content-Type':'application/json'}:{}),...(admin&&auth?{Authorization:'Bearer '+jwt()}:{})};
    return worker.fetch(new Request(url,{method:body?'POST':'GET',headers,...(body?{body:JSON.stringify(body)}:{})}),env);
  }
  return {env,DB,sqlite,api,worker,call,calls,native,variants,collections,signedURL,close:()=>sqlite.close(),setRate:n=>{rate=n;},failRate:value=>{failRate=value;}};
}

import { InputError, cents } from './quote-domain.mjs';
import { clean } from './management-domain.mjs';

const variantFields=`id title sku price inventoryQuantity image{url altText} product{id title handle productType status publishedOnPublication(publicationId:$publication) featuredImage{url altText}
  box:metafield(namespace:"custom",key:"unidades_por_caja"){value}
  quarter:metafield(namespace:"custom",key:"cargo_1_4_bulto"){value}
  half:metafield(namespace:"custom",key:"cargo_1_2_bulto"){value}}`;
const profileFields='id firstName lastName displayName defaultEmailAddress{emailAddress} defaultPhoneNumber{phoneNumber} defaultAddress{company province phone} quoteProfile:metafield(namespace:"$app",key:"quote_profile"){value}';
export function profileView(c) {
  let p={};try{p=JSON.parse(c.quoteProfile?.value||'{}');}catch{}
  if(!p||typeof p!=='object'||Array.isArray(p))p={};
  const field=k=>typeof p[k]==='string'?p[k]:'';
  return {id:c.id.split('/').pop(),name:c.displayName||[c.firstName,c.lastName].filter(Boolean).join(' '),firstName:c.firstName||'',lastName:c.lastName||'',email:c.defaultEmailAddress?.emailAddress||'',
    phone:field('phone')||c.defaultPhoneNumber?.phoneNumber||c.defaultAddress?.phone||'',company:field('company')||c.defaultAddress?.company||'',province:field('province')||c.defaultAddress?.province||'',cuit:field('cuit')};
}
export async function managementCustomer(shopify,id) {
  if(!/^[1-9]\d{0,19}$/.test(id||'')) throw new InputError('Cliente inválido.');
  const result=await shopify.graphql(`query ManagementCustomer($id:ID!){customer(id:$id){${profileFields}}}`,{id:`gid://shopify/Customer/${id}`});
  if(result.customer?.id!==`gid://shopify/Customer/${id}`)throw new InputError('No encontramos al cliente.',404);
  return profileView(result.customer);
}
export async function managementCustomers(shopify,search='',after=null) {
  const result=await shopify.graphql(`query ManagementCustomers($query:String,$after:String){customers(first:50,query:$query,after:$after){nodes{${profileFields}} pageInfo{hasNextPage endCursor}}}`,{query:clean(search,150)||null,after});
  return {clients:result.customers.nodes.map(profileView),nextCursor:result.customers.pageInfo.hasNextPage?result.customers.pageInfo.endCursor:null};
}
export async function managementCollections(shopify,env) {
  const collections=new Map(),cursors=new Set();let after=null;
  do{
    const result=await shopify.graphql(`query ManagementCollections($publication:ID!,$after:String){collections(first:250,after:$after,sortKey:TITLE){nodes{id title handle publishedOnPublication(publicationId:$publication)} pageInfo{hasNextPage endCursor}}}`,{publication:env.SHOPIFY_PUBLICATION_ID,after});
    for(const c of result.collections.nodes){
      const title=c.title.normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toLowerCase();
      if(c.publishedOnPublication&&title!=='catalogo'&&c.handle!=='catalogo')collections.set(c.id,{id:c.id.split('/').pop(),title:c.title});
    }
    if(!result.collections.pageInfo.hasNextPage)break;
    after=result.collections.pageInfo.endCursor;
    if(!after||cursors.has(after))throw new InputError('No pudimos cargar todas las colecciones. Volvé a intentar.',502);
    cursors.add(after);
  }while(after);
  return {collections:[...collections.values()]};
}
export async function managementProducts(shopify,env,{ids,search='',after=null,collection=''}={}) {
  if(collection&&!/^[1-9]\d{0,19}$/.test(collection))throw new InputError('Colección inválida.');
  const variables={publication:env.SHOPIFY_PUBLICATION_ID};
  let result,nodes,pageInfo;
  if(ids){
    if(!ids.length||ids.length>100||ids.some(id=>!/^\d{1,20}$/.test(id)))throw new InputError('Variantes inválidas.');
    result=await shopify.graphql(`query ManagementVariants($ids:[ID!]!,$publication:ID!){shop{currencyCode} nodes(ids:$ids){... on ProductVariant{${variantFields}}}}`,{...variables,ids:ids.map(id=>`gid://shopify/ProductVariant/${id}`)});nodes=result.nodes;
  }else{
    const term=clean(search,150),query=collection?`collection:${collection}${term?` AND (${term})`:''}`:term||null;
    result=await shopify.graphql(`query ManagementCatalog($query:String,$after:String,$publication:ID!){shop{currencyCode} productVariants(first:50,query:$query,after:$after){nodes{${variantFields}} pageInfo{hasNextPage endCursor}}}`,{...variables,query,after});nodes=result.productVariants.nodes;pageInfo=result.productVariants.pageInfo;
  }
  if(result.shop.currencyCode!=='USD')throw new InputError('La gestión requiere precios nativos de Shopify en USD. Revisá la moneda configurada.',503);
  const products=nodes.filter(n=>n?.product?.status==='ACTIVE'&&n.product.publishedOnPublication).map(n=>{
    const field=k=>n.product[k]?.value,box=Number(field('box'));
    const validCharge=k=>typeof field(k)==='string'&&/^\d+(?:\.\d{1,4})?$/.test(field(k));
    return {id:n.id.split('/').pop(),productId:n.product.id.split('/').pop(),name:n.product.title,variant:n.title==='Default Title'?'':n.title,sku:n.sku||'',image:n.image?.url||n.product.featuredImage?.url||'',handle:n.product.handle,category:n.product.productType||'Productos',
      base:cents(n.price),box,quarter:validCharge('quarter')?cents(field('quarter')):0,half:validCharge('half')?cents(field('half')):0,stock:n.inventoryQuantity??null,
      pricingReady:Number.isSafeInteger(box)&&box>0&&validCharge('quarter')&&validCharge('half')};
  });
  return {products,nextCursor:pageInfo?.hasNextPage?pageInfo.endCursor:null};
}

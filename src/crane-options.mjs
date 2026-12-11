export function loadCraneOptions(storage) {
  let raw={};try{raw=JSON.parse(storage.getItem('cart-crane-view')??'{}')??{}}catch{}
  return {quality:['auto','high','balanced','low'].includes(raw.quality)?raw.quality:'auto',steady:raw.steady===true,contrast:raw.contrast===true};
}
export function saveCraneOptions(storage,options){try{storage.setItem('cart-crane-view',JSON.stringify(options))}catch{}}

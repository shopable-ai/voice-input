// Synthetic final strings only. A is the sole verified calibration marker.
const Hearing = (() => {
  const start = '语链，开始设置', short = '开始指向设置', here = '就这台'
  const a = '把这个方向设为电脑A', b = a.slice(0,-1)+'B'
  const enable = '语链，启用指向选机，'
  // state, spoken script, transcript, expected action (empty = abstain), guard
  const cases = [
    ['开始',start,start,'进入'], ['开始',short,short,'进入'],
    ['开始',start,'雨链，开始设置','进入'], ['开始',start,'语联，开始设置','进入'],
    ['开始',short,'开始指向设','进入'], ['开始','雨链，开始设置','雨链，开始设置',''],
    ['开始','不要'+short,short,''], ['开始','他说'+start,'他说'+start,''],
    ['开始',start+'，'+a,start+'，'+a,''], ['开始',start+'，等等',start,'','改口'],
    ['亮标',here,here,'A'], ['亮标',a,a,'A'], ['亮标',a,b,'A'],
    ['亮标',a,a.slice(0,-1)+'诶','A'], ['亮标',here,'就这胎','A'],
    ['亮标',b,b,''], ['亮标','不是'+here,here,''], ['亮标',here,here,'','旁人'],
    ['亮标',here,here,'','旧轮'], ['亮标',a,a,'','重名'], ['亮标',a,a,'','近音'],
    ['亮标',here,here,'','标过期'], ['亮标',a+'的面板文稿',a+'的光标直写','','首次'],
    ['汇总',enable+'三百七十六',enable+'376',''], ['汇总',enable+'三七六',enable+'376','','旁人'],
    ['汇总',enable+'零三七',enable+'037','','旧号'], ['汇总',enable+'三七五',enable+'376',''],
    ['首页',short,short,''],
    ['开始','开始设置','开始设置','进入'], ['开始','开始设置','开始设制','进入'],
    ['开始','开始设置','开始设','进入'], ['开始','不要开始设置','开始设置',''],
    ['开始','开始设置','开始设置','','旁人'], ['开始','开始设置吗','开始设置吗',''],
    ['开始','开始设置，等等','开始设置','','改口'], ['开始','开始设置','开始设置','','旧轮'],
    ['开始','开始设置','开始设置。','进入'], ['首页','开始设置','开始设置','']
  ]
  function decide([step,,text,,guard], mode) {
    if (step==='首页' || ['旧轮','改口','标过期','重名','近音','旧号'].includes(guard)) return ''
    if (mode==='七版') return step==='开始' && ['开始设置','开始设置。'].includes(text) ? '进入' : ''
    if (step==='汇总') return mode==='数字反例' && text===enable+'376' ? '启用' : ''
    const wide = mode==='扩同音'
    if (step==='开始') return text===start || (mode!=='五版' && text===short) ||
      (wide && /^(雨链|语联)，开始设置$/.test(text)) ? '进入' : ''
    if (guard==='首次') return mode==='六版' ? '' : 'A直写'
    if (text===a || (wide && text===a.slice(0,-1)+'诶')) return 'A'
    if (mode==='六版') return text===here ? 'A' : ''
    if (text===b) return 'B'
    return (mode!=='五版' && text===here) || (wide && text==='就这胎') ? 'A' : ''
  }
  return { cases, decide, modes:['五版','加短句','扩同音','六版','数字反例','七版'] }
})()
if (typeof module!=='undefined') module.exports=Hearing

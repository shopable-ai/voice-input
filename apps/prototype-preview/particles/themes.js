/* 390 × 844 design space. The host owns source images and all hit targets.
 * layer(kind, count, bounds, size, alpha, seconds, travel, palette)
 * Each bounds entry is [left, top, width, height] of particle midpoints.
 * travel is [dx,dy,side sway]. The low/lite presets thin EACH layer.
 */
((w)=>{
'use strict';
const layer=(kind,count,bounds,size,alpha,seconds,travel,palette)=>({kind,count,bounds,size,alpha,seconds,travel,palette});
const dawn=['#fffada','#ffc689','#ffdfa1'], ice=['#abffed','#b5dfff','#c6bcff'];
const wood=['#fff7bf','#ffe0a2','#ffffdd'], brass=['#ffca63','#fff3be','#f7b45b'];
const leaf=['#617537','#94a64d','#b29637'], blush=['#feafad','#fff0bf','#ffddd3'];
const themes={
  cloud:{name:'云海晨光',burst:'glint',colors:dawn,origin:[80,615],layers:[
    layer('fog',5,[[15,575,357,100]],[68,108],.27,6,[109,-17,7],['#ffc194','#fce0c6']),
    layer('dust',25,[[12,520,350,158],[21,140,305,124]],[2.4,5.6],.95,4.6,[49,-81,11],dawn),
    layer('glint',8,[[6,529,260,141],[20,98,345,152]],[7,15],.95,4.4,[20,-48,5],dawn)]},
  rose:{name:'玫瑰花语',burst:'petal',colors:['#bf2659','#fa7a91','#ee536d'],origin:[290,605],layers:[
    layer('petal',13,[[20,89,350,200],[26,531,340,153],[11,265,55,235],[328,226,48,283]],[19,38],.92,5.7,[-53,198,20],['#e05277','#c5375f','#fd7993']),
    layer('pollen',17,[[16,146,360,165],[17,495,355,207]],[3.6,6.2],.87,4.7,[-32,94,13],['#cf5e6d','#f5ac67'])]},
  aurora:{name:'极光山湖',burst:'glint',colors:ice,origin:[97,218],layers:[
    layer('dust',40,[[14,109,363,165],[10,186,363,129],[16,465,361,151]],[2.4,5.1],.99,4.5,[45,-42,14],ice),
    layer('glint',15,[[20,99,343,128],[7,525,372,107]],[8,16],.99,3.6,[21,-35,5],ice),
    layer('reflection',9,[[37,609,316,48]],[10,27],.79,3,[13,5,4],ice)]},
  fan:{name:'风扇 · 晚风',burst:'foil',colors:blush,origin:[327,519],layers:[
    layer('foil',18,[[7,180,52,455],[320,185,60,457]],[8,14],.98,3.9,[45,-154,13],blush),
    layer('dust',14,[[18,151,55,476],[301,126,87,525]],[3.1,6.7],.97,3.1,[27,-148,16],blush)]},
  front:{name:'同席静坐 · 正面',burst:'leaf',colors:leaf,origin:[295,602],layers:[
    layer('leaf',11,[[315,85,66,260],[16,149,76,241],[267,533,108,150]],[18,34],.94,6,[-55,180,18],leaf),
    layer('dust',22,[[14,80,112,354],[204,87,155,186],[35,556,303,118]],[3.4,6.6],.99,5,[22,-95,8],wood),
    layer('glint',4,[[67,596,251,81]],[8,14],.86,4.1,[18,-17,2],wood)]},
  overhead:{name:'同席静坐 · 俯视',burst:'foil',colors:brass,origin:[275,600],layers:[
    layer('leaf',6,[[4,93,63,222],[310,380,61,230],[34,542,296,124]],[17,29],.85,6.6,[68,172,13],['#827327','#a38031','#64733c']),
    layer('glint',9,[[228,454,74,108],[51,493,112,148]],[8,18],.97,3.3,[18,-30,3],['#ffd15a','#fffcce']),
    layer('foil',17,[[5,392,116,236],[284,230,95,348],[24,591,336,102]],[5,10],.98,4.8,[36,-93,13],brass)]},
  light:{name:'许愿 · 光体',burst:'prism',colors:['#b6ffe4','#ffdc84','#ffeabb'],origin:[313,372],layers:[
    layer('prism',23,[[47,76,279,127],[32,318,82,203],[275,304,95,182]],[9,18],.99,4,[16,-129,16],['#70ffda','#a5ffe4','#ffd979']),
    layer('dust',26,[[83,91,210,114],[22,264,98,263],[256,225,108,301]],[2.8,5.8],.99,3.5,[-13,-115,14],['#70f8d2','#ffe59b']),
    layer('glint',7,[[84,88,211,91],[22,390,83,131]],[8,17],.97,3,[5,-38,5],wood)]},
  sculpture:{name:'许愿 · 雕塑',burst:'foil',colors:brass,origin:[70,373],layers:[
    layer('smoke',2,[[34,353,11,35],[337,420,11,28]],[25,36],.45,5,[4,-9,7],['#ffe2b6','#ffdbaa']),
    layer('foil',16,[[12,120,112,263],[260,122,116,257],[41,421,315,123]],[4,9],.94,5,[-29,-107,13],brass),
    layer('glint',7,[[33,207,87,248],[283,244,87,224]],[6,15],.92,3.4,[12,-39,3],brass)]}
};
// Subject exclusions apply to idle and action accents, in addition to the live host's controls.
themes.front.protect=[[144,147,102,117]];
themes.overhead.protect=[[139,115,117,112]];
themes.light.protect=[[86,186,218,119]];
themes.sculpture.protect=[[139,85,105,107],[104,202,187,46],[135,381,117,42]];
themes.fan.protect=[[88,85,214,249]];
w.YulianParticleThemes=Object.freeze(themes);
})(window);

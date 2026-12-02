// Optional Ollama backend constraint. The existing client still validates
// the complete envelope, identity, actual source offsets and protected spans.
const object = properties => ({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const string = {type:'string'};
const index = {type:'integer',minimum:0};
function constrain(body, guided=false, indexed=false, anchored=false, canonical=false) {
  const request = JSON.parse(body.messages[1].content);
  const exact = value => ({type:'string',enum:[value]});
  let edits = object({start:index,end:index,from:string,to:string,kind:{type:'string',enum:request.data.allowed},reason:string});
  if(anchored) {
    const anchors = [];
    const text = request.data.inputText;
    const terms = canonical ? request.data.terms.flatMap(t=>t.aliases.map(alias=>[t.standard,alias])) : require('./matrix.cjs').terms;
    for(const [standard,alias] of terms) {
      for(let start=text.indexOf(alias);start!==-1;start=text.indexOf(alias,start+alias.length)) {
        anchors.push({start,end:start+alias.length,from:alias,kind:'recognition',standard});
      }
    }
    const stutter = text.match(/^(我|先|就)\1/u);
    if(stutter) anchors.push({start:0,end:stutter[0].length,from:stutter[0],kind:'repetition'});
    if(anchors.length) {
      const choices = anchors.map(a=>object({start:{type:'integer',enum:[a.start]},end:{type:'integer',enum:[a.end]},from:exact(a.from),to:canonical && a.standard ? exact(a.standard) : string,kind:exact(a.kind),reason:string}));
      edits = choices.length===1 ? choices[0] : {anyOf:choices};
    }
  }
  const uncertain = object({start:index,end:index,text:string,reason:string});
  const schema = object({
    schema:exact(request.schema),
    identity:object(Object.fromEntries(Object.entries(request.identity).map(([key,value])=>[key,exact(value)]))),
    edits:{type:'array',items:edits},uncertain:{type:'array',items:uncertain}
  });
  let messages = body.messages;
  if(guided) {
    const system = body.messages[0].content + '\nIf input is already correct, or the correction is uncertain, use empty edits and empty uncertain arrays. Do not report unchanged words. Copy each from substring exactly. Offsets count JavaScript UTF-16 units, starting at zero. An example with input "Use Markdwon now" has one recognition edit from "Markdwon" to "Markdown", start 4, end 12.';
    let user = body.messages[1];
    if(indexed) {
      const offsets = [];
      let offset = 0;
      for(const char of request.data.inputText) {
        offsets.push([offset,char]);
        offset += char.length;
      }
      user = {role:'user',content:JSON.stringify({...request,utf16Index:offsets,exclusiveEnd:offset})};
    }
    messages = [{role:'system',content:system+' Keep each reason short.'+(canonical?' Consider confirmed terms supplied in data.terms for lexical ASR errors. If the context supports the registered spelling, propose it exactly. If ambiguous, preserve the input.':'')},user];
  }
  return {...body,messages,response_format:{type:'json_schema',json_schema:{name:'refinement',strict:true,schema}},seed:42,reasoning_effort:'none'};
}
module.exports = {constrain};

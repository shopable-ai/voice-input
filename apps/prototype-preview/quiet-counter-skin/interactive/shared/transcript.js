'use strict';
// A single document string feeds the summary, reading view, editor and copy.
// Ordinary QA6 entries start on the next line. Never add a second separator
// when the preceding gesture already supplied a newline or a blank line.
function draftValue(flow) {
  let value='',start=0;
  if(flow)flow.replaceChildren();
  for(const item of localDraft) {
    if(value&&!value.endsWith('\n'))value+='\n';
    if(flow&&['h1','h2','h3','h4','bold','quote'].includes(item.format)) {
      if(start<value.length)flow.append(value.slice(start));
      const range=document.createElement('span');
      range.className=item.format;
      range.textContent=item.text;
      flow.append(range);
      start=value.length+item.text.length;
    }
    value+=item.text;
  }
  if(flow&&start<value.length)flow.append(value.slice(start));
  return value;
}
function showDraft() {
  const value=draftValue($('draftFlow'));
  $('draft').classList.toggle('empty',!value);
  $('summary').hidden=!value;
  $('tail').textContent=value;
  scrollIntent=false;
  hideThumb();
  text.scrollTop=localDraft.length>base.length?text.scrollHeight:0;
  text.onscroll();
}

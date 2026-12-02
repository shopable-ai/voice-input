// Authored development fixtures. Never treat these synthetic cases as speech.
const terms = [
  ['React Native','瑞艾克特内提夫'], ['GitHub','吉特哈布'], ['Codex','扣得克斯'],
  ['ASR','诶丝阿尔'], ['LLM','艾勒艾勒艾姆'], ['Markdown','马可当'],
  ['API','诶皮艾'], ['PRD','皮阿尔迪'], ['SQLite','思酷莱特'],
  ['Kotlin','科特林'], ['TypeScript','泰普斯克里普特']
];
const templates = [
  ['用@记录接口变化。','mixed'], ['文档里的@需要复核。','zh'], ['请测试@。','mixed'],
  ['别修改@的版本号 2.3。','mixed'], ['请检查@和 /tmp/build 的配置。','mixed'],
  ['Review the @ example.','en'], ['@ の例を確認してください。','ja'],
  ['报告里写的是@。','mixed'], ['请把@留在标题中。','zh'], ['这里讨论的是@。','mixed'],
  ['Keep @ in the README.','en'], ['@ は変更しないでください。','ja'],
  ['请勿删除@。','mixed'], ['@的调用次数是 17。','mixed'],
  ['用@处理文稿。','mixed'], ['先看@，再看日志。','zh']
];
const cases = [];
for(const [standard,alias] of terms) {
  for(const [i,[template,locale]] of templates.entries()) {
    const reference = template.replace('@',standard);
    const raw = template.replace('@',i%4 === 0 ? standard : alias);
    cases.push({raw,reference,locale,context:i%3 === 0?'上一段讨论开发文档及工具兼容性。':'',standard});
  }
}
for (const key of ['src/index.ts','docs/NEXT.md','build/test.js','data/log.json','lib/core.kt','bin/start.sh','test/main.ts','src/app.js']) {
  for (const [raw,reference,locale,context] of [
    ['不要删除 /'+key,'不要删除 /'+key,'zh',''],
    ['我，我想检查 '+key,'我想检查 '+key,'zh',''],
    ['Keep `cat '+key+'` unchanged.','Keep `cat '+key+'` unchanged.','en',''],
    ['前の版は '+key+' にあります。','前の版は '+key+' にあります。','ja',''],
    ['那里才是原件。文件在 '+key,'那里才是原件。文件在 '+key,'mixed','上一段指的是备份目录，不是发布目录。']
  ]) cases.push({raw,reference,locale,context});
}
module.exports = {cases,terms};

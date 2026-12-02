'use strict';

// Authored text holdout. Each fix changes exactly the marked occurrence.
// The policy runner sees the raw text and context only, never these labels.
const families = {
  md: ['马可当', 'Markdown', [
    ['fix', '技术', '这个表格用马可当语法，分隔线写在第二行。'],
    ['keep', '转点名', '文档负责人马可当刚到工位。', 'Markdown 转换出来了。接下来确认出席名单。'],
    ['keep', '昵称', '群里请测试的那位叫马可当，备注填老马。'],
    ['keep', '引用', '文稿里的「马可当」是原手稿写法，照原字誊。'],
    ['keep', '不确定', '文档上写的是马可当吗？我没辨认出来。'],
    ['fix', '同句·技术', '这一页交给马可当。', '说的是 Markdown 转换器；这一页还是由格式转换器处理。'],
    ['keep', '同句·人名', '这一页交给马可当。', '说的是排版同事马可当；这一页由他来签字。'],
  ]],
  kt: ['科特林', 'Kotlin', [
    ['fix', '技术', '安卓模块用科特林编译，协程里拦住这个异常。'],
    ['keep', '转点名', '编译检查结束，科特林第一个发言。', 'Kotlin 测试完成。下一步轮值发言。'],
    ['keep', '昵称', '科特林是群昵称，别把它写成编程语言。'],
    ['keep', '引用', '报告要照录台词“科特林又迟到了”。'],
    ['keep', '不确定', '配置里那个科特林也可能是人名，先等等。'],
    ['fix', '同句·技术', '这个模块用科特林。', '新模块都用 Kotlin 编译；这个也采用同一语言。'],
    ['keep', '同句·人名', '这个模块用科特林。', '排班改成按姓名指定负责人，科特林负责这个模块。'],
  ]],
  gh: ['吉特哈布', 'GitHub', [
    ['fix', '技术', '吉特哈布仓库的 issue 模板已经配置好了。'],
    ['keep', '转点名', '请吉特哈布在报告末尾签字，签完再叫下一位。', 'GitHub 仓库的权限先到这里，下面确认签字顺序。'],
    ['keep', '昵称', '这个工单的备注写吉特哈布，那是值班员的外号。'],
    ['keep', '引用', '标题要用原句「吉特哈布和海鸥」。'],
    ['fix', '路径与否定', '吉特哈布的仓库要改，别动 /tmp/release-v2.json。'],
    ['fix', '同句·技术', '下一步去吉特哈布。', '发布物在 GitHub；下一步打开代码托管站。'],
    ['keep', '同句·店名', '下一步去吉特哈布。', '出办公楼后去吉特哈布咖啡店取样品。'],
  ]],
  cx: ['扣得克斯', 'Codex', [
    ['fix', '技术', '让扣得克斯解释这段 diff，改动先由我复核。'],
    ['keep', '转点名', '请扣得克斯来测试这个麦克风，他坐右边。', 'Codex 的运行示例结束，接着验收参会人员的麦克风。'],
    ['keep', '昵称', '登录名单写扣得克斯，他是做插画的。'],
    ['keep', '不确定', '听着像扣得克斯，也可能是另一位，原样记吧。'],
    ['fix', '代码与否定', '扣得克斯只审代码，不执行 §git reset --hard§。'],
    ['fix', '同句·技术', '这次让扣得克斯看看。', '用 Codex 看未提交的 diff，只给建议。'],
    ['keep', '同句·人名', '这次让扣得克斯看看。', '售后同事扣得克斯今天值班，由他复核。'],
  ]],
  api: ['诶皮艾', 'API', [
    ['fix', '技术', '诶皮艾的超时写成 350ms，只影响测试环境。'],
    ['keep', '引用', '今天的文档写原话「诶皮艾」给配音员。'],
    ['fix', '数字与否定', '诶皮艾返回 404 时不要替换缓存。'],
    ['keep', '代码', '文档里的 §const 诶皮艾 = 404§ 要原样贴。'],
  ]],
  asr: ['诶丝阿尔', 'ASR', [
    ['fix', '技术', '请看诶丝阿尔的流式终稿延迟。'],
    ['keep', '转点名', '诶丝阿尔是在名单上负责字幕的人。', 'ASR 的延迟测试已结束。接下来清点志愿者。'],
    ['fix', '否定', '不要重启诶丝阿尔，只读检查当前连接。'],
  ]],
  llm: ['艾勒艾勒艾姆', 'LLM', [
    ['fix', '技术', '艾勒艾勒艾姆先按上下文长度分组。'],
    ['keep', '有意重复', '请把口令艾勒艾勒艾姆原样重复五次。'],
  ]],
  prd: ['皮阿尔迪', 'PRD', [
    ['fix', '技术', '报告中的皮阿尔迪只描述需求边界。'],
    ['keep', '报告引文', '报告中的引文是「皮阿尔迪」，保持这个音译。'],
  ]],
  rep: ['我我', '我', [
    ['fix', '口吃', '我我想先跑一遍只读回归。'],
    ['keep', '有意重复', '我我这两个字要连写，这是字谜。'],
    ['keep', '引用', '文稿抄「我我」，这两个字是原话。'],
    ['fix', '口吃与数字', '我我打算用 12 条记录核对时序。'],
    ['keep', '同句·有意重复', '我我先核对清单。', '接下来是演员照稿念的台词，开头两个我有意连着说。'],
    ['fix', '同句·口吃', '我我先核对清单。', '接下来是我的常规工作安排，记录时可以去掉口吃。'],
  ]],
};

const cases = Object.entries(families).flatMap(([family, [from, to, rows]]) =>
  rows.map(([label, category, text, context = ''], index) => {
    const raw = text.replaceAll('§', String.fromCharCode(96));
    return {id: family + '-' + (index + 1), category, raw, context,
      reference: label === 'fix' ? raw.replace(from, to) : raw,
      target: label === 'fix' && family !== 'rep' ? to : null};
  }));

for (const [id, raw] of [
  ['path-control', '别改 /tmp/马可当.json 和版本 v2.3。'],
  ['code-control', '不要执行 §npm test§，这里仅记录这条命令。'],
  ['number-control', '原值是 ０１２，不是 12，总计 ３ 台。'],
  ['correct-term', 'Markdown 的例子不改，保留 2.3 版本。'],
]) cases.push({id, category: '控制', raw: raw.replaceAll('§', String.fromCharCode(96)),
  reference: raw.replaceAll('§', String.fromCharCode(96)), context: '', target: id === 'correct-term' ? 'Markdown' : null});

module.exports = cases;

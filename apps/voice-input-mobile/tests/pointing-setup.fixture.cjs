// Browser-only fixture. No Metro server, native modules, microphone or receivers.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { dirname, join } = require('node:path');
const ts = require('typescript');

const sha256 = data => createHash('sha256').update(data).digest('hex');

// Bundle the installed CommonJS renderers in memory. Only these five actual
// application modules are reachable. Stop at the native audio boundary.
function bundle() {
  const sources = {};
  const modules = new Map();
  const native = ['AppState', 'Pressable', 'ScrollView', 'StyleSheet', 'Text', 'TextInput', 'View'];
  const virtual = {
    'react-native': 'module.exports={Platform:{OS:"android"},' + native.map(name =>
      name + ':require("react-native-web/dist/cjs/exports/' + name + '")').join(',') + '};window.fixture.scaleText(module.exports)',
    'expo-audio': 'module.exports=window.fixture.audio',
    'expo-modules-core': 'module.exports=window.fixture.engine',
  };
  for (const name of ['PointingSetup.tsx', 'ComputerChoices.tsx', 'pointing.ts', 'pointingCommand.ts', 'offlineMandarin.ts']) {
    const source = readFileSync(join(__dirname, '../src', name), 'utf8');
    sources[name] = sha256(source);
    virtual['./' + name.split('.')[0]] = ts.transpileModule(source, { fileName: name, compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    } }).outputText;
  }
  function load(name, from = __dirname) {
    const stub = Object.hasOwn(virtual, name);
    const file = stub ? name : require.resolve(name, { paths: [from] });
    if (modules.has(file)) return modules.get(file).id;
    const entry = { id: modules.size };
    modules.set(file, entry);
    const source = stub ? virtual[name] : readFileSync(file, 'utf8');
    entry.code = source.replace(/\brequire\(['"]([^'"]+)['"]\)/g, (_, dependency) =>
      'get(' + load(dependency, stub ? __dirname : dirname(file)) + ')');
    return entry.id;
  }
  const ids = ['react', 'react-dom/client', 'react-native', './PointingSetup', './ComputerChoices'].map(name => 'get(' + load(name) + ')');
  const code = [...modules.values()].map(entry => 'function(module,exports){\n' + entry.code + '\n}');
  const script = [
    'const process={env:{NODE_ENV:"production"}},__DEV__=false,global=window;',
    'const modules=[' + code.join(',') + '],cache={};',
    'function get(id){if(!cache[id]){const m=cache[id]={exports:{}}; modules[id](m,m.exports)}return cache[id].exports}',
    '(' + mount.toString() + ')(() => [' + ids + ']);',
  ].join('\n');
  return { script, sources };
}

function mount(imports) {
  const events = [];
  const h = window.fixture = { events, points: [], command: '', offline: null, buffers: [] };
  // Enlarge only text and line boxes. Keep the viewport and touch targets at
  // their original CSS sizes. This is not Android's system font scaling.
  h.scaleText = native => {
    if (!window.fontScale || window.fontScale === 1) return;
    const sheet = native.StyleSheet;
    native.StyleSheet = { ...sheet, create(styles) {
      for (const style of Object.values(styles)) {
        for (const key of ['fontSize', 'lineHeight']) if (style[key]) style[key] *= window.fontScale;
      }
      return sheet.create(styles);
    } };
  };
  class AudioStream {
    callbacks = {};
    addListener(name, fn) {
      this.callbacks[name] = fn;
      return { remove: () => delete this.callbacks[name] };
    }
    async start() {
      this.isStreaming = true;
      events.push('start');
      const bytes = Uint8Array.of(23, 45);
      h.buffers.push(bytes);
      this.callbacks.audioStreamBuffer({ data: bytes.buffer, channels: 1, sampleRate: 16000 });
    }
    stop() { this.isStreaming = false; events.push('stop'); }
    release() { events.push('release'); }
  }
  h.audio = { AudioModule: { AudioStream }, getRecordingPermissionsAsync: async () => ({ granted: !h.denied }) };
  h.engine = { requireOptionalNativeModule(name) {
    if (name !== 'VoiceOfflineNative') throw Error('Unexpected engine');
    return {
      async prepare() { events.push('prepare'); await h.prepare; },
      async recognize(bytes) {
        h.buffers.push(bytes);
        events.push('decode');
        await h.decode;
        return h.command;
      },
      async cancel() { events.push('cancel'); },
    };
  } };

  const [React, { createRoot }, { ScrollView }, { PointingSetup }, { ComputerChoices }] = imports();
  const root = createRoot(document.getElementById('app'));
  const props = h.props = {
    devices: [
      { key: 'a', name: '电脑 A', address: 'a.test:8088', mode: 'panel', panelKey: 'panel-a' },
      { key: 'b', name: '工作机', address: 'b.test:8088', mode: 'focused',
        range: { yaw: 0, pitch: 0, halfWidth: 15, halfHeight: 7 } },
      { key: 'c', name: '工作机', address: 'c.test:8088' },
    ],
    enabled: false, disabled: false,
    sample: async () => {
      events.push('sample');
      if (!h.points.length) throw Error('请重新对准');
      return h.points.shift();
    },
    onSave(key, range, alias) {
      events.push({ save: key, range, alias });
      props.devices = props.devices.map(d => d.key === key ? { ...d, range, alias } : d);
      props.enabled = false;
      h.render();
      return true;
    },
    onToggle(enabled) {
      if (h.rejectToggle) { events.push('toggle-rejected'); return false; }
      events.push({ enabled });
      props.enabled = enabled;
      h.render();
      return true;
    },
    onBeforeListen() { events.push('before'); },
    async onIdentify(key, signal) {
      events.push({ identify: key, signal: signal instanceof AbortSignal });
      if (key === h.offline) throw Error('离线，请检查连接。');
      if (h.delayIdentify) {
        signal?.addEventListener('abort', () => events.push('identify-aborted'), { once: true });
        return new Promise(resolve => { h.resolveIdentify = resolve; });
      }
      return '已确认';
    },
  };
  h.render = () => root.render(React.createElement(ScrollView, { testID: 'settings-scroll', style: { maxHeight: 568 } },
    h.choices && React.createElement(ComputerChoices, {
      devices: props.devices, single: props.devices.length === 1, disabled: props.disabled,
      selected: h.selected, sound: !h.muted,
      onSelect(device) {
        events.push({ select: device.key });
        h.selected = device.key;
        props.enabled = false;
        h.render();
      },
      onCue(key, cue) {
        events.push({ key, cue });
        props.devices = props.devices.map(d => d.key === key ? { ...d, cue } : d);
        h.render();
      },
    }),
    props.devices.length > 1 && React.createElement(PointingSetup, props)));
  h.render();
}

module.exports = { bundle, sha256 };

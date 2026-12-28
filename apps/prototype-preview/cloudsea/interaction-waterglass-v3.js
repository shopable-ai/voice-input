// Original short, non-musical water-glass cue; ignores any piece melody.
// Original isolated source tones, no score or melody used.
function createWaterGlass(context,soft=false) {
 const sr=context.sampleRate, cached=[], duration=1.38;
 // Matched duration, fundamental ranges and RMS. A is an irregular glass resonator;
 // B is a damped fluid/bubble resonance, not a melody or continuous background.
 return (_piece,step)=>{
  const i=((Number(step)||0)%4+4)%4;
  if(cached[i])return cached[i];
  const length=Math.round(sr*duration),buffer=context.createBuffer(1,length,sr),data=buffer.getChannelData(0);
  const f=[485,545,432,610][i];
  let seed=4173+i,low=0,ss=0,peak=0;
  const modes=soft?[[1,.105,.38],[.64,.018,.28],[1.92,.009,.19],[2.89,.004,.10]]:[[1,.098,.38],[1.011,.028,.32],[2.74,.018,.20],[5.02,.005,.075]];
  for(let n=0;n<length;n++){
   const t=n/sr,tail=Math.min(1,(duration-t)/.20);
   seed=(Math.imul(seed,1664525)+1013904223)>>>0;
   const noise=(seed/4294967296)*2-1;
   low+=.09*(noise-low);
   let v=0;
   const drift=soft?(-f*.23*.051*(1-Math.exp(-t/.051))):(.08*Math.sin(2*Math.PI*2.2*t)*Math.exp(-t/.22));
   for(const [ratio,amp,decay] of modes) {
    const phase=2*Math.PI*(ratio*(f*t+drift));
    v+=amp*Math.sin(phase)*Math.exp(-t/decay);
   }
   // A very soft, colored contact sound; no harsh broadband electronic click.
   v+=(noise-low)*(soft?.012:.007)*Math.exp(-t/.017)+low*.012*Math.exp(-t/.085);
   // Slightly diffuse reflection, rather than a repetitive pitched echo.
   for(const [dt,g] of [[.049,.037],[.109,.023],[.182,.012]]) {
    if(n>=dt*sr)v+=g*data[n-Math.round(dt*sr)];
   }
   const env=(1-Math.exp(-t/.011))*tail;
   data[n]=v*env; ss+=data[n]**2; peak=Math.max(peak,Math.abs(data[n]));
  }
  const scale=Math.min(.032/Math.sqrt(ss/length),.16/peak);
  for(let n=0;n<length;n++)data[n]*=scale;
  return cached[i]=buffer;
 };
}

'use strict';
// The gesture and explicit audition share the same instrument. Only the full
// audition has a clock of its own. In normal use the hand supplies the rhythm.
function createInteractionFeedback(select, players, originalCall = null) {
  // Only the QA 6 entry supplies the selected 07 WAV. Older studies keep their own renderer.
  const natural = () => originalCall && select.value === 'meow';
  const Audio = window.AudioContext || window.webkitAudioContext;
  const stableMs = 70, intervalMs = 150, resumeMs = 100;
  // Keep the entire note, including its release, 12 dB below an explicit audition.
  const gestureGain = .25;
  const voices = new Set();
  let context, instrument, render, vibrationUntil = 0, song = 0, index = 0;
  let confirmed, lastBeat, timer, revision = 0, firstBeat;
  let audition = false, playbackTimer, positionTimer;

  const instruments = {
    waterglass: {create:createWaterGlass, step:"试听玻璃共鸣", tail:0, help:"玻璃共鸣 · 听写时自动变轻。", unavailable:"浏览器不支持玻璃共鸣音效。"},
    piano: {create:createPiano, step:'弹一拍', tail:1600,
      help:'听写时琴声自动变轻，试听音量不变。', unavailable:'浏览器不支持琴音。'},
    meow: originalCall ? {step:'试听一声', help:'07 原声 · 按下轻响一次，松手和取消不再响。'} : {create:createMeow, step:'试听一声', tail:0,
      help:'听写时猫叫自动变轻，试听音量不变。', unavailable:'浏览器不支持猫叫音效。'}
  };
  // Only the archived A/B audition still offers the bubble sample.
  if (select.querySelector('option[value="waterglass-soft"]')) {
    instruments['waterglass-soft'] = {create:ctx=>createWaterGlass(ctx,true), step:'试听水珠共振',
      tail:0, help:'水珠的柔软声色；匹配长度与响度。', unavailable:'浏览器不支持水杯琴音效。'};
  }
  const hapticHelp = '开始听写、换档停稳或回中时，轻振一次。';
  const hapticError = '浏览器无法轻振，可改用钢琴键。';
  const audioError = '暂时无法发声，请检查浏览器的声音权限或重试。';
  function report(message) {
    for (const player of players) {
      const hint = player.querySelector('small');
      if (hint.textContent !== message) hint.textContent = message;
    }
  }
  function length(piece) { return piece.bars.length * piece.rhythm.length; }
  function showPosition(position = index) {
    const piece = pianoPieces[song];
    for (const player of players) {
      player.querySelector('.piece b').textContent = piece.name;
      player.querySelector('.piece span').textContent = '第 ' + (song+1) + ' 首　' + position + ' / ' + length(piece) + ' 拍';
      const listen = player.querySelector('.listen');
      const label = audition ? '停止试听' : '试听整曲';
      if (listen.textContent !== label) listen.textContent = label;
    }
  }

  function damp(voice) {
    voices.delete(voice);
    const {source, gain} = voice;
    try {
      if (context.state === 'running' && !document.hidden && voice.when <= context.currentTime) {
        const now = context.currentTime;
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(0, now + .012);
        source.stop(now + .012);
      } else {
        gain.disconnect();
        source.stop();
      }
    } catch { gain.disconnect(); }
  }
  function playOriginal(gesture = false) {
    if (document.hidden || document.querySelector('#phone.live') || !originalCall.paused) return;
    const request = ++revision;
    originalCall.volume = gesture ? gestureGain : 1;
    originalCall.play().then(() => {
      if (request === revision) report(instrument.help);
    }).catch(() => {
      if (request === revision) report(audioError);
    });
  }
  function silence() {
    if (originalCall && !originalCall.paused) {
      originalCall.pause();
      originalCall.currentTime = 0;
    }
    clearTimeout(timer);
    clearTimeout(playbackTimer);
    clearTimeout(positionTimer);
    revision++;
    if (audition) { audition = false; showPosition(); }
    for (const voice of voices) damp(voice);
    if (performance.now() < vibrationUntil) {
      try { navigator.vibrate(0); } catch { /* Output is optional. */ }
    }
    vibrationUntil = 0;
  }
  function play(piece, step, when = 0, gesture = false) {
    // Piano keys can ring together. A new gesture cuts the previous meow short.
    if (!audition && select.value === 'meow') {
      for (const voice of voices) damp(voice);
    } else if (voices.size >= (select.value.startsWith('waterglass') ? 3 : audition ? 9 : 8)) damp(voices.values().next().value);
    const source = context.createBufferSource(), gain = context.createGain();
    gain.gain.value = gesture ? gestureGain : 1;
    source.buffer = render(piece, step);
    source.connect(gain).connect(context.destination);
    // Anchor the clock after the first buffer has been rendered. Allow a
    // ninth slot for the queued note without cutting an audible piano tail.
    if (audition) when = Math.max(when, context.currentTime + .015);
    const voice = {source, gain, when, gesture};
    source.onended = () => {
      voices.delete(voice);
      source.disconnect();
      gain.disconnect();
    };
    source.start(when);
    voices.add(voice);
    report(instrument.help);
    return when;
  }

  function advanceSong() {
    song = (song + 1) % pianoPieces.length;
    index = 0;
  }
  // Audition from the first measure without consuming the user's place.
  // Use the audio clock for timing, scheduling only the next attack ahead.
  function listen(request) {
    const piece = pianoPieces[song];
    // Leave time to render the next beat even on a busy frame. The shortest
    // beat is 175 ms. Only the audition gets this lookahead, never gestures.
    const aheadMs = 150;
    let step = 0, when = 0;
    function tick() {
      if (request !== revision || document.hidden) return;
      try {
        if (step === length(piece)) { audition = false; showPosition(); return; }
        when = play(piece, step, when);
        const position = ++step;
        positionTimer = setTimeout(() => {
          if (request === revision) showPosition(position);
        }, (when - context.currentTime) * 1000);
        when += piece.rhythm[(step-1) % piece.rhythm.length] / 1000;
        const tail = step === length(piece) ? instrument.tail : -aheadMs;
        playbackTimer = setTimeout(tick, (when - context.currentTime) * 1000 + tail);
      } catch { silence(); report(audioError); }
    }
    tick();
  }

  async function beat(mode) {
    if (natural()) {
      if (mode === 'single') playOriginal();
      return;
    }
    const whole = mode === 'song';
    if (whole && select.value.startsWith('waterglass')) return;
    if (audition) {
      silence();
      if (whole) return;
    }
    if (select.value === 'off' || document.hidden) return;
    lastBeat = performance.now();
    if (select.value === 'haptic') {
      silence();
      try {
        if (!navigator.vibrate?.(18)) { report(hapticError); return; }
        vibrationUntil = lastBeat + 18;
        report(hapticHelp);
      } catch { report(hapticError); }
      return;
    }
    if (!Audio) return;
    if (whole) { silence(); audition = true; showPosition(0); }
    const request = ++revision;
    try {
      if (!context || context.state === 'closed') {
        context = new Audio({latencyHint:'interactive'});
        render = instrument.create(context);
      }
      // Only time the asynchronous resume. Synchronous cold initialization
      // can take much longer and cannot be interrupted by a newer gesture.
      if (context.state !== 'running') {
        const waiting = performance.now();
        let deadline;
        try {
          await Promise.race([context.resume(), new Promise(done => { deadline = setTimeout(done, resumeMs); })]);
        } finally { clearTimeout(deadline); }
        if (request !== revision || document.hidden) return;
        if (context.state !== 'running' || performance.now() - waiting > resumeMs) {
          silence(); report(audioError); return;
        }
      }
      // While opening, a suspended state belongs to the resume check above.
      // Cancelling it as an interruption would hide the first timeout hint.
      context.onstatechange ??= () => { if (context.state !== 'running') silence(); };
      if (whole) return listen(request);
      if (index === length(pianoPieces[song])) advanceSong();
      play(pianoPieces[song],index,0,mode === 'gesture');
      lastBeat = performance.now();
      showPosition(++index);
    } catch {
      if (request === revision) { silence(); report(audioError); }
    }
  }

  function configure() {
    silence();
    // Compare the same piece from its first beat when switching timbres.
    index = 0;
    if (natural()) originalCall.preload = 'auto';
    instrument = instruments[select.value];
    if (!instrument) song = 0;
    if (instrument && context && !natural()) {
      render = instrument.create(context);
    } else if (context) {
      context.onstatechange = null;
      context.close().catch(() => {});
      context = render = null;
    }
    for (const player of players) {
      const button = player.querySelector('.step');
      button.textContent = instrument ? instrument.step : '试一下';
      button.hidden = natural() ? false : instrument ? !Audio : select.value === 'off' || !navigator.vibrate;
      for (const el of player.querySelectorAll('.piece,.listen,.nextSong')) el.hidden = !!natural() || !instrument || !Audio || select.value.startsWith('waterglass');
    }
    showPosition();
    if (select.value === 'off') report('手势反馈已关闭。');
    else if (instrument) report(natural() || Audio ? instrument.help : instrument.unavailable);
    else report(navigator.vibrate ? hapticHelp : hapticError);
  }
  for (const player of players) {
    player.querySelector('.step').onclick = () => beat('single');
    player.querySelector('.listen').onclick = () => beat('song');
    player.querySelector('.nextSong').onclick = () => { silence(); advanceSong(); showPosition(); };
  }
  configure();

  function start() {
    if (natural()) {
      silence(); // End an audition or a previous press, never overlap two calls.
      return playOriginal(true);
    }
    confirmed = 'plain';
    // A single test note can still be ringing even with the song player idle.
    for (const voice of voices) if (!voice.gesture) damp(voice);
    beat('gesture');
    firstBeat = revision;
  }
  function release() {
    if (natural()) return; // The one-shot cue belongs to the press, never the receipt.
    if (!instrument) return silence();
    // Never trigger a new note on release. Let the current chord decay.
    // WebKit can resume just after touchend on a quick first tap. Only that
    // initial request may still start, within the resume deadline above.
    clearTimeout(timer);
    if (revision !== firstBeat) revision++;
  }
  function move(format) {
    if (format === 'cancel') { silence(); return; }
    if (natural() || select.value === 'off') return;
    clearTimeout(timer);
    // A held position replaces any previous candidate. The visual choice
    // and the format used on release never wait for this feedback timer.
    if (format === confirmed) return;
    function settle() {
      // The first async resume may have completed after this move began.
      const remaining = lastBeat + intervalMs - performance.now();
      if (remaining > 0) { timer = setTimeout(settle, Math.ceil(remaining)); return; }
      confirmed = format;
      beat('gesture');
    }
    timer = setTimeout(settle, stableMs);
  }
  return {start, move, release, silence, configure};
}

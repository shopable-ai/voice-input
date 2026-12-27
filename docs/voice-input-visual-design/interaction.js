'use strict';
// The gesture and explicit audition share the same instrument. Only the full
// audition has a clock of its own. In normal use the hand supplies the rhythm.
function createInteractionFeedback(select, players) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  const stableMs = 70, intervalMs = 150, resumeMs = 100;
  // Keep the entire note, including its release, 12 dB below an explicit audition.
  const gestureGain = .25;
  const voices = new Set();
  let context, instrument, render, vibrationUntil = 0, song = 0, index = 0;
  let confirmed, lastBeat, timer, revision = 0, firstBeat;
  let audition = false, playbackTimer, positionTimer;

  const instruments = {
    piano: {create:createPiano, step:'弹一拍', tail:1600,
      help:'听写时琴声自动变轻，试听音量不变。', unavailable:'浏览器不支持琴音。'},
    meow: {create:createMeow, step:'试听一声', tail:0,
      help:'听写时猫叫自动变轻，试听音量不变。', unavailable:'浏览器不支持猫叫音效。'}
  };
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
  function silence() {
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
    } else if (voices.size >= (audition ? 9 : 8)) damp(voices.values().next().value);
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
    const whole = mode === 'song';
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
    instrument = instruments[select.value];
    if (!instrument) song = 0;
    if (instrument && context) {
      render = instrument.create(context);
    } else if (context) {
      context.onstatechange = null;
      context.close().catch(() => {});
      context = render = null;
    }
    for (const player of players) {
      const button = player.querySelector('.step');
      button.textContent = instrument ? instrument.step : '试一下';
      button.hidden = instrument ? !Audio : select.value === 'off' || !navigator.vibrate;
      for (const el of player.querySelectorAll('.piece,.listen,.nextSong')) el.hidden = !instrument || !Audio;
    }
    showPosition();
    if (select.value === 'off') report('手势反馈已关闭。');
    else if (instrument) report(Audio ? instrument.help : instrument.unavailable);
    else report(navigator.vibrate ? hapticHelp : hapticError);
  }
  for (const player of players) {
    player.querySelector('.step').onclick = () => beat('single');
    player.querySelector('.listen').onclick = () => beat('song');
    player.querySelector('.nextSong').onclick = () => { silence(); advanceSong(); showPosition(); };
  }
  configure();

  function start() {
    confirmed = 'plain';
    // A single test note can still be ringing even with the song player idle.
    for (const voice of voices) if (!voice.gesture) damp(voice);
    beat('gesture');
    firstBeat = revision;
  }
  function release() {
    if (!instrument) return silence();
    // Never trigger a new note on release. Let the current chord decay.
    // WebKit can resume just after touchend on a quick first tap. Only that
    // initial request may still start, within the resume deadline above.
    clearTimeout(timer);
    if (revision !== firstBeat) revision++;
  }
  function move(format) {
    if (select.value === 'off') return;
    if (format === 'cancel') { silence(); return; }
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

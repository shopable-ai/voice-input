import json


READY_ASR = {'url': 'wss://asr.example.test/'}


def seed_recording_preview(page, **values):
    seed = json.dumps({'asr': READY_ASR, **values})
    page.add_init_script(f'''(() => {{
        const key = 'voice-gesture-demo-r2';
        if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({seed}));
    }})()''')

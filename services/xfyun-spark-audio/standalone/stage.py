"""Build the existing app with a reviewable overlay. Never patch the working mobile tree."""
import argparse
import hashlib
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
MODEL = 'vosk-model-small-cn-0.22'
ZIP = ROOT / '.runtime/legacy-quick-docs/demo-vosk' / (MODEL + '.zip')
ZIP_SHA = '3af8b0e7e0f835ae9d414ce5df580237a3cfb08d586c9fbbb0f7ff29ad5b14ba'
JS_SHA = '29504515526e974f4cb053cf08811c4de5fb2a74007c0a5a957db50eaa8d5d0c'


def check(value, message):
    if not value:
        raise ValueError(message)


def stage(root, model, web):
    app = root / 'apps/voice-input-mobile'
    source = ROOT / 'apps/voice-input-mobile'
    check((source/'node_modules/expo').is_dir(), 'Install locked mobile dependencies first')
    check(hashlib.sha256(model.read_bytes()).hexdigest() == ZIP_SHA, 'Wrong Mandarin model archive')
    ignore = shutil.ignore_patterns('build', '.cxx', '.gradle', 'local.properties', '*.keystore', '*.jks',
                                    '.env*', '.DS_Store', '*.pem', '.git', 'Pods', 'node_modules')
    app.mkdir(parents=True)
    for folder in ('src','tests','scripts','public','android','modules','assets','locales'):
        shutil.copytree(source/folder, app/folder, ignore=ignore)
    for file in ('package.json','package-lock.json','metro.config.js','index.ts','tsconfig.json','app.json'):
        shutil.copy2(source/file, app/file)
    # Some packages include their actual JS in build/, so do not filter these dependencies.
    shutil.copytree(source/'node_modules', app/'node_modules', symlinks=True,
                    ignore=shutil.ignore_patterns('.gradle', '.cxx', '.cache'))
    for folder in ('packages/voice-input-core','apps/desktop-receiver/internal/pairingcode'):
        shutil.copytree(ROOT/folder, root/folder, ignore=ignore)
    for file in ('apps/desktop-receiver/go.mod','apps/desktop-receiver/go.sum',
                 'services/voice-input-text-gateway/credential.cjs'):
        (root/file).parent.mkdir(parents=True,exist_ok=True)
        shutil.copy2(ROOT/file, root/file)
    subprocess.run(['git','apply','--check','-p1',str(HERE/'mobile.patch')],cwd=app,check=True)
    subprocess.run(['git','apply','-p1',str(HERE/'mobile.patch')],cwd=app,check=True)
    for file in (HERE/'src').glob('*.ts'):
        check(not (app/'src'/file.name).exists(), 'Overlay collides with '+file.name)
        shutil.copy2(file,app/'src')
    module = app/'modules/voice-offline-native'
    shutil.copytree(HERE/'modules'/module.name, module, ignore=ignore)
    assets = module/'android/src/main/assets'
    with zipfile.ZipFile(model) as z:
        z.extractall(assets)
    if web:
        if web == 'npm':
            subprocess.run(['npm','pack','--ignore-scripts','--registry=https://registry.npmjs.org',
                            'vosk-browser@0.0.8'],cwd=root,check=True,stdout=subprocess.DEVNULL)
            web = root/'vosk-browser-0.0.8.tgz'
        with tarfile.open(web) as archive:
            data = archive.extractfile('package/dist/vosk.js').read()
        check(hashlib.sha256(data).hexdigest()==JS_SHA, 'Wrong browser decoder')
        (app/'public/vosk-0.0.8.js').write_bytes(data)
        with tarfile.open(app/'public/mandarin-0.22.tar.gz','w:gz',format=tarfile.USTAR_FORMAT) as archive:
            archive.add(assets/MODEL,arcname='model')
    return app


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--model',type=Path,default=ZIP)
    parser.add_argument('--web',metavar='npm|TARBALL',help='Also prepare EGO assets from npm or a local pinned tarball')
    args=parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='yuho-stage-') as base:
        # Move the completed stage out only after all checks passed.
        temp=Path(base).resolve()
        staged=stage(temp/'project',args.model,args.web)
        target=temp.with_name(temp.name+'-ready')
        check(not target.exists(), 'Unexpected output collision')
        (temp/'project').rename(target)
        print(target/staged.relative_to(temp/'project'))

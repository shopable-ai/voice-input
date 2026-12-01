'use strict';
// Generated Android source intentionally excludes all keystores. Create only the
// conventional local debug key, never a release key or a tracked credential.
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const app=path.join(root,'android','app');
if(!fs.existsSync(path.join(app,'build.gradle')))throw Error('Generate or restore the Android source first');
const key=path.join(app,'debug.keystore');
if(fs.existsSync(key)){
 if(!fs.lstatSync(key).isFile())throw Error('Unexpected debug keystore path');
 console.log('Existing local debug keystore retained');
 process.exit(0);
}
const exe=process.platform==='win32'?'keytool.exe':'keytool';
const command=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,'bin',exe):exe;
const result=spawnSync(command,['-genkeypair','-keystore',key,'-storetype','JKS','-storepass','android','-keypass','android','-alias','androiddebugkey','-keyalg','RSA','-keysize','2048','-validity','10000','-dname','CN=Android Debug,O=Android,C=US'],{stdio:'inherit'});
if(result.error||result.status!==0||!fs.existsSync(key))throw Error('Local debug key creation failed: '+(result.error?.message??result.status));
console.log('Created local debug key; do not commit or use for production signing');

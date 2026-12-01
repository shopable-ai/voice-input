'use strict';
const path=require('node:path');
const {runTests}=require('@vscode/test-electron');
runTests({version:'1.96.4',extensionDevelopmentPath:path.resolve(__dirname,'..'),
  extensionTestsPath:path.resolve(__dirname,'real_editor.cjs'),
  launchArgs:['--disable-gpu','--disable-workspace-trust','--skip-welcome','--skip-release-notes']})
  .catch(error=>{console.error('Actual VS Code integration failed:',error.message);process.exitCode=1;});

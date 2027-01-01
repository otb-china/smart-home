// Keep online tests out of release automation. Each suite owns its simulated clock and globals.
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const cwd=fileURLToPath(new URL('../',import.meta.url))
for(const name of ['permissions.cjs','push-security.mjs','voice-security.mjs','voice-dialogue.cjs',
  'ha-route.cjs','mobile.cjs','control-feedback.cjs','rule-execution.cjs','printer.cjs','plug-links.cjs','async-component.cjs','whats-new.cjs']){
  execFileSync(process.execPath,['tests/'+name],{cwd,stdio:'inherit'})
}

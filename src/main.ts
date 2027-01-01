import { createApp } from 'vue'
import './theme.css'
import './dark.css'
import { installChunkErrorRecovery } from './asyncComponent'
import App from './App.vue'

installChunkErrorRecovery()
createApp(App).mount('#app')

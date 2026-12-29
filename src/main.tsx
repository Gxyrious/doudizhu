import './i18n'
import { createRoot } from 'react-dom/client'
import App from './App'
import './base.css'
import './table.css'
import './table-info.css'
import './dialogs.css'
import './account.css'
import './settlement.css'

createRoot(document.getElementById('root')!).render(<App />)

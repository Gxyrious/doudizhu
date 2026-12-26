import legacy from '../locales/legacy/zh-CN.json' with { type: 'json' }
import type { Role } from './protocol.js'

export function recordRole(value: unknown): Role {
  return value === 'landlord' || value === legacy.landlord ? 'landlord' : 'farmer'
}

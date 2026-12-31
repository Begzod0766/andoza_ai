import { describe, it, expect } from 'vitest'
import { facadeOrderCsv } from '../facadeCsv'

const lines = [
  { id: 'M1-F1', cabinetId: 'c1', length: 718, width: 598, qty: 1, materialId: 'm1', hinges: { heights: [100, 618], sides: ['left' as const] } },
  { id: 'M2-F1', cabinetId: 'c2', length: 1198, width: 397.5, qty: 2, materialId: null, hinges: { heights: [100, 639.5, 1098], sides: ['left' as const, 'right' as const] } },
  { id: 'M3-T1', cabinetId: 'c2', length: 598, width: 238, qty: 3, materialId: 'm1' },
]
const labels = { cabinet: (id: string) => (id === 'c1' ? 'M1' : 'M2'), material: (id: string | null) => (id ? 'MDF Oq' : '=cmd') }

describe('facadeOrderCsv', () => {
  const csv = facadeOrderCsv(lines, labels)
  const rows = csv.slice(1).split('\r\n')
  it('has a BOM and the fixed header', () => {
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(rows[0]).toBe('Shkaf;Uzunlik;Eni;Soni;Material;m²;Petlya soni;Petlya balandligi (pastdan), mm;Petlya tomoni')
  })
  it('one line per cabinet, area with a decimal comma', () => {
    expect(rows[1]).toBe('M1;718;598;1;MDF Oq;0,429;2;100 / 618;chap')
    expect(rows[2]).toBe("M2;1198;397,5;2;'=cmd;0,952;3;100 / 639,5 / 1098;chap, o'ng")
  })
  it('a drawer front has no hinges', () => {
    expect(rows[3]).toBe('M2;598;238;3;MDF Oq;0,427;;;')
  })
})

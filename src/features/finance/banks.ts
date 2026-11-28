/**
 * Банки Украины для подсказок и распознавания выписок.
 * mfo — коды банка (МФО), которые стоят внутри IBAN (UAxx XXXXXX ...): по ним выписку узнаём надёжнее всего.
 */
export interface BankInfo {
  id: string
  name: string
  mfo?: string[]
  /** как банк может называться в файле выписки (в нижнем регистре) */
  aliases: string[]
}

export const BANKS: BankInfo[] = [
  { id: 'monobank', name: 'Monobank', mfo: ['322001'], aliases: ['monobank', 'монобанк', 'універсал банк', 'universal bank'] },
  { id: 'oschad', name: 'Ощадбанк', mfo: ['300465', '328845'], aliases: ['ощадбанк', 'oschadbank', 'ощадний банк'] },
  { id: 'ukrgasbank', name: 'Укргазбанк', mfo: ['320478'], aliases: ['укргазбанк', 'ukrgasbank', 'укргаз'] },
  { id: 'radabank', name: 'Радабанк', mfo: ['306500'], aliases: ['радабанк', 'radabank'] },
  { id: 'raiffeisen', name: 'Райффайзен', mfo: ['300335', '380805'], aliases: ['райффайзен', 'raiffeisen', 'райфайзен'] },
  { id: 'privat', name: 'ПриватБанк', mfo: ['305299'], aliases: ['приватбанк', 'privatbank'] },
  { id: 'pumb', name: 'ПУМБ', aliases: ['пумб', 'pumb'] },
  { id: 'abank', name: 'А-Банк', aliases: ['а-банк', 'a-bank'] },
  { id: 'sense', name: 'Sense Bank', aliases: ['sense bank', 'сенс банк'] },
]

export const BANK_BY_ID = new Map(BANKS.map((b) => [b.id, b]))

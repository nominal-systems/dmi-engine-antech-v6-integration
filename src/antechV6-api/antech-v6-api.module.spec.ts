import { Logger } from '@nestjs/common'
import { HttpService } from '@nestjs/axios'
import { Test } from '@nestjs/testing'
import { AntechV6ApiModule, httpTimeoutFromEnv } from './antech-v6-api.module'

describe('httpTimeoutFromEnv', () => {
  const saved = process.env.ANTECH_V6_HTTP_TIMEOUT_MS
  let warn: jest.SpyInstance

  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
  })

  afterEach(() => {
    warn.mockRestore()
    if (saved === undefined) delete process.env.ANTECH_V6_HTTP_TIMEOUT_MS
    else process.env.ANTECH_V6_HTTP_TIMEOUT_MS = saved
  })

  it('gives a call to Antech 60 s by default', () => {
    delete process.env.ANTECH_V6_HTTP_TIMEOUT_MS

    expect(httpTimeoutFromEnv()).toBe(60000)
    expect(warn).not.toHaveBeenCalled()
  })

  it.each(['20000', ' 20000 ', '1', String(2 ** 31 - 1)])(
    'reads ANTECH_V6_HTTP_TIMEOUT_MS=%p',
    (value) => {
      process.env.ANTECH_V6_HTTP_TIMEOUT_MS = value

      expect(httpTimeoutFromEnv()).toBe(Number(value))
      expect(warn).not.toHaveBeenCalled()
    },
  )

  it.each(['', ' '])(
    'keeps 60 s without a warning when ANTECH_V6_HTTP_TIMEOUT_MS is %p, as if unset',
    (value) => {
      process.env.ANTECH_V6_HTTP_TIMEOUT_MS = value

      expect(httpTimeoutFromEnv()).toBe(60000)
      expect(warn).not.toHaveBeenCalled()
    },
  )

  it.each([
    '0',
    '-1',
    '20s',
    'NaN',
    'Infinity',
    '0.5',
    '20000.5',
    '1e-7',
    '2e4',
    '0x10',
    String(2 ** 31),
  ])('keeps 60 s and warns when ANTECH_V6_HTTP_TIMEOUT_MS is %p', (value) => {
    process.env.ANTECH_V6_HTTP_TIMEOUT_MS = value

    expect(httpTimeoutFromEnv()).toBe(60000)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toContain(`ANTECH_V6_HTTP_TIMEOUT_MS='${value}'`)
  })
})

describe('AntechV6ApiModule', () => {
  const saved = process.env.ANTECH_V6_HTTP_TIMEOUT_MS

  afterEach(() => {
    if (saved === undefined) delete process.env.ANTECH_V6_HTTP_TIMEOUT_MS
    else process.env.ANTECH_V6_HTTP_TIMEOUT_MS = saved
  })

  it('reads the timeout when the module is built, not when its file loads', async () => {
    process.env.ANTECH_V6_HTTP_TIMEOUT_MS = '20000'

    const moduleRef = await Test.createTestingModule({ imports: [AntechV6ApiModule] }).compile()

    expect(moduleRef.get(HttpService).axiosRef.defaults.timeout).toBe(20000)
    await moduleRef.close()
  })
})

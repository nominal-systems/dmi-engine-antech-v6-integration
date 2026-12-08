import { httpTimeoutFromEnv } from './antech-v6-api.module'

describe('httpTimeoutFromEnv', () => {
  const saved = process.env.ANTECH_V6_HTTP_TIMEOUT_MS

  afterEach(() => {
    if (saved === undefined) delete process.env.ANTECH_V6_HTTP_TIMEOUT_MS
    else process.env.ANTECH_V6_HTTP_TIMEOUT_MS = saved
  })

  it('gives a call to Antech 60 s by default', () => {
    delete process.env.ANTECH_V6_HTTP_TIMEOUT_MS

    expect(httpTimeoutFromEnv()).toBe(60000)
  })

  it('reads ANTECH_V6_HTTP_TIMEOUT_MS', () => {
    process.env.ANTECH_V6_HTTP_TIMEOUT_MS = '20000'

    expect(httpTimeoutFromEnv()).toBe(20000)
  })

  it.each(['', ' ', '0', '-1', '20s', 'NaN', 'Infinity', String(2 ** 31)])(
    'keeps 60 s when ANTECH_V6_HTTP_TIMEOUT_MS is %p',
    (value) => {
      process.env.ANTECH_V6_HTTP_TIMEOUT_MS = value

      expect(httpTimeoutFromEnv()).toBe(60000)
    },
  )
})

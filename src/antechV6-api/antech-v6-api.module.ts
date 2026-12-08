import { Logger, Module } from '@nestjs/common'
import { HttpModule, HttpService } from '@nestjs/axios'
import { ClientsModule, Transport } from '@nestjs/microservices'
import { ConfigModule, ConfigService } from '@nestjs/config'
import { AntechV6ApiHttpService } from './antechV6-api-http.service'
import { APP_INTERCEPTOR } from '@nestjs/core'
import { AntechV6ApiInterceptor } from './antechV6-api.interceptor'

const DEFAULT_HTTP_TIMEOUT_MS = 60000
// Node timers cap at 2^31-1 ms; anything larger fires after 1 ms.
const MAX_TIMEOUT_MS = 2 ** 31 - 1

// How long a call to Antech may take, in milliseconds: ANTECH_V6_HTTP_TIMEOUT_MS, or 60 s when it is
// unset or not a positive number (axios takes 0 or NaN as no timeout at all, and throws on a
// negative one).
export function httpTimeoutFromEnv(): number {
  const raw = process.env.ANTECH_V6_HTTP_TIMEOUT_MS
  if (raw === undefined || raw.trim() === '') {
    return DEFAULT_HTTP_TIMEOUT_MS
  }

  const value = Number(raw)
  if (Number.isFinite(value) && value > 0 && value <= MAX_TIMEOUT_MS) {
    return value
  }

  new Logger('AntechV6ApiModule').warn(
    `ANTECH_V6_HTTP_TIMEOUT_MS='${raw}' is not a valid timeout in milliseconds: using ${DEFAULT_HTTP_TIMEOUT_MS}`,
  )
  return DEFAULT_HTTP_TIMEOUT_MS
}

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    HttpModule.register({
      timeout: httpTimeoutFromEnv(),
    }),
    ClientsModule.registerAsync([
      {
        name: 'API_SERVICE',
        imports: [ConfigModule],
        inject: [ConfigService],
        useFactory: async (configService: ConfigService) => ({
          transport: Transport.MQTT,
          options: {
            ...configService.get('mqtt'),
          },
        }),
      },
    ]),
  ],
  providers: [
    {
      provide: AntechV6ApiHttpService,
      useExisting: HttpService,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: AntechV6ApiInterceptor,
    },
  ],
  exports: [AntechV6ApiHttpService],
})
export class AntechV6ApiModule {
  constructor(private readonly httpService: HttpService) {}
}

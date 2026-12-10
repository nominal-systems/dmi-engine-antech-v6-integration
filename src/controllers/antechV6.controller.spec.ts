import { Logger } from '@nestjs/common'
import { ApiEvent, OrderCreatedResponse, OrderStatus } from '@nominal-systems/dmi-engine-common'
import { AntechV6Controller } from './antechV6.controller'
import { AntechV6Service } from '../services/antechV6.service'
import { AntechV6MessageData } from '../interfaces/antechV6-message-data.interface'

describe('AntechV6Controller', () => {
  const accessToken = '7c0f3e9a51d24b6e8a3f0c1d2e4b5a69'
  const clinicAccessionId = 'PIMS-140039-1001'
  const submissionUri = `https://antech-ui.example/testGuide?ClinicAccessionID=${clinicAccessionId}&accessToken=${accessToken}`
  const levels = ['log', 'error', 'warn', 'debug', 'verbose', 'fatal'] as const

  let antechV6Service: { createOrder: jest.Mock }
  let controller: AntechV6Controller
  let logged: Array<{ level: string; message: string }>

  beforeEach(() => {
    antechV6Service = { createOrder: jest.fn() }
    controller = new AntechV6Controller(antechV6Service as unknown as AntechV6Service)
    logged = []
    for (const level of levels) {
      jest.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => {
        logged.push({ level, message: args.map((arg) => String(arg)).join(' ') })
      })
    }
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  const createOrder = (reply: OrderCreatedResponse): Promise<OrderCreatedResponse> => {
    antechV6Service.createOrder.mockResolvedValue(reply)
    const msg = { data: { payload: {}, integrationOptions: {}, providerConfiguration: {} } }
    return controller.createOrder(msg as unknown as ApiEvent<AntechV6MessageData>)
  }

  describe('createOrder()', () => {
    it.each([OrderStatus.WAITING_FOR_INPUT, OrderStatus.SUBMITTED, OrderStatus.ACCEPTED])(
      'logs an order created as %s by its ClinicAccessionID, never by its submissionUri or access token',
      async (status) => {
        await createOrder({
          requisitionId: clinicAccessionId,
          externalId: clinicAccessionId,
          status,
          submissionUri,
        })

        expect(logged).toHaveLength(1)
        expect(logged[0].message).toContain(clinicAccessionId)
        expect(logged[0].message).not.toContain(accessToken)
        expect(logged[0].message).not.toContain('accessToken=')
      },
    )

    it('logs a pre-order as placed, and returns its submissionUri with the access token unchanged', async () => {
      const reply: OrderCreatedResponse = Object.freeze({
        requisitionId: clinicAccessionId,
        externalId: clinicAccessionId,
        status: OrderStatus.WAITING_FOR_INPUT,
        submissionUri,
      })

      const response = await createOrder(reply)

      expect(logged).toEqual([
        {
          level: 'log',
          message: `Antech V6 pre-order placed. ClinicAccessionID=${clinicAccessionId}`,
        },
      ])
      expect(response).toBe(reply)
      expect(response.submissionUri).toBe(submissionUri)
    })
  })
})

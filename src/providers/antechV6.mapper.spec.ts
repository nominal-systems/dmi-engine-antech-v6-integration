import { AntechV6Mapper } from './antechV6-mapper'
import { Logger } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import {
  CreateOrderPayload,
  FileUtils,
  OrderStatus,
  ReferenceRangeType,
  Result,
  ResultStatus,
  TestResultItem,
  TestResultItemInterpretationCode,
} from '@nominal-systems/dmi-engine-common'
import {
  AntechV6AbnormalFlag,
  AntechV6LabOrderStatus,
  AntechV6LabResultStatus,
  AntechV6OrderStatus,
  AntechV6PetSex,
  AntechV6PreOrder,
  AntechV6Result,
  AntechV6TestGuide,
  AntechV6UnitCodeResult,
} from '../interfaces/antechV6-api.interface'
import {
  ServiceType,
  TestResult,
} from '@nominal-systems/dmi-engine-common/lib/interfaces/provider-service'
import * as path from 'path'
import { DEFAULT_PET_SPECIES } from '../constants/default-pet-species'
import { TEST_RESULT_SEQUENCING_MAP } from '../constants/test-result-sequencing-map.constant'
import {
  ANTECH_V6_GROUPED_TEST_RESULTS_FLAG,
  FEATURE_FLAG_PROVIDER,
  type FeatureFlagProvider,
} from '../feature-flags/feature-flag.interface'

/* A status as the wire delivers it: a plain string parsed from JSON text, never an enum member. */
const wireStatus = (orderStatus: string): AntechV6OrderStatus =>
  JSON.parse(JSON.stringify(orderStatus))

describe('AntechV6Mapper', () => {
  let mapper: AntechV6Mapper
  let featureFlagProviderMock: FeatureFlagProvider
  const metadataMock = {
    integrationOptions: {
      username: 'PIMS_USER',
      password: 'devtest',
      clinicId: '140039',
      labId: '1',
    },
    providerConfiguration: {
      baseUrl: 'https://margaapi-pims.marsvh.com',
      uiBaseUrl: 'https://margaui-pims.marsvh.com',
      PimsIdentifier: 'PIMS',
    },
  }

  beforeEach(async () => {
    featureFlagProviderMock = {
      isEnabled: jest.fn().mockReturnValue(false),
    }
    const module = await Test.createTestingModule({
      providers: [
        AntechV6Mapper,
        {
          provide: FEATURE_FLAG_PROVIDER,
          useValue: featureFlagProviderMock,
        },
      ],
    }).compile()

    mapper = module.get<AntechV6Mapper>(AntechV6Mapper)
  })

  it('should be defined', () => {
    expect(mapper).toBeDefined()
  })

  describe('mapCreateOrderPayload()', () => {
    const payload = {
      requisitionId: 'VCHOSJW1',
      integrationId: '26740bd3-44ee-47f9-aa6c-466ec702cdb7',
      patient: {
        name: 'Gilbert',
        identifier: [
          {
            id: 703,
            system: 'pims:patient:id',
            value: 'GILBERT',
          },
        ],
        species: '36c3cde0-bd6b-11eb-9610-302432eba3e9',
        breed: '1ddc1bc2-d7ed-11ea-aee5-302432eba3ec',
        sex: 'MALE',
        birthdate: null,
        weightMeasurement: null,
        weightUnits: null,
        id: '192931a6-4067-4019-8d94-612c1e08b51a',
      },
      client: {
        id: '80ea84f3-86cf-4b56-a6be-2ff6c50d7274',
        firstName: 'Marcellus',
        lastName: 'Kerluke',
        isStaff: false,
      },
      veterinarian: {
        id: '672b294e-9a57-49ba-8504-642965827981',
        firstName: 'Neva',
        lastName: 'Klein',
        identifier: [
          {
            id: 902,
            system: 'pims:veterinarian:id',
            value: '99',
          },
        ],
      },
      status: 'ACCEPTED',
      tests: [
        {
          code: 'SA804',
        },
        {
          code: 'CAC655S',
        },
      ],
      externalId: null,
      submissionUri: null,
      devices: null,
      technician: null,
      notes: null,
      labRequisitionInfo: null,
      id: '8fce8113-4ab4-4f4c-b80a-b4ebd00e49a9',
      editable: false,
      createdAt: '2024-03-13T15:51:39.607Z',
      updatedAt: '2024-03-13T15:51:39.607Z',
    } as unknown as CreateOrderPayload

    it('should map the payload to an Antech PreOrder', () => {
      const expected: AntechV6PreOrder = {
        LabID: 1,
        ClinicID: '140039',
        ClinicAccessionID: 'VCHOSJW1',
        ClientID: '80ea84f3-86cf-4b56-a6be-2ff6c50d7274',
        ClientFirstName: 'Marcellus',
        ClientLastName: 'Kerluke',
        DoctorID: '99',
        DoctorFirstName: 'Neva',
        DoctorLastName: 'Klein',
        PetID: 'GILBERT',
        PetName: 'Gilbert',
        PetSex: AntechV6PetSex.UNKNOWN,
        PetAge: 1,
        PetAgeUnits: 'Y',
        SpeciesID: DEFAULT_PET_SPECIES,
        BreedID: 370,
        OrderCodes: ['SA804', 'CAC655S'],
      }
      expect(mapper.mapCreateOrderPayload(payload, metadataMock)).toEqual(expected)
    })

    it('should trim client name whitespace', () => {
      const payloadWithSpaces = {
        ...payload,
        client: {
          ...payload.client,
          firstName: '  Marcellus  ',
          lastName: '  Kerluke  ',
        },
      }
      const result = mapper.mapCreateOrderPayload(payloadWithSpaces as any, metadataMock as any)
      expect(result.ClientFirstName).toBe('Marcellus')
      expect(result.ClientLastName).toBe('Kerluke')
    })

    it('should set DoctorID to empty string if missing in payload', () => {
      const payloadNoDoctorId = {
        ...payload,
        veterinarian: {
          firstName: 'Neva',
          lastName: 'Klein',
        },
      } as unknown as CreateOrderPayload

      const result = mapper.mapCreateOrderPayload(payloadNoDoctorId, metadataMock)
      expect(result.DoctorID).toBe('')
    })

    it('should fit every name to the characters Antech allows', () => {
      const payloadWithSymbols = {
        ...payload,
        patient: { ...payload.patient, name: 'Rex Jr.' },
        client: { ...payload.client, firstName: 'Roger "Doc"', lastName: 'O\u2019Brien & Sons' },
        veterinarian: { ...payload.veterinarian, firstName: 'José', lastName: 'Smith (DVM)' },
      } as unknown as CreateOrderPayload

      const result = mapper.mapCreateOrderPayload(payloadWithSymbols, metadataMock)
      expect(result.ClientFirstName).toBe("Roger 'Doc'")
      expect(result.ClientLastName).toBe("O'Brien - Sons")
      expect(result.DoctorFirstName).toBe('Jose')
      expect(result.DoctorLastName).toBe('Smith -DVM-')
      expect(result.PetName).toBe('Rex Jr-')
    })

    it('should remove parentheses and their content from client names only', () => {
      const payloadWithParentheses = {
        ...payload,
        patient: { ...payload.patient, name: 'Rex (2)' },
        client: { ...payload.client, firstName: 'Robert (Bob)', lastName: '(Nickname) Smith' },
        veterinarian: { ...payload.veterinarian, firstName: 'Ann (A)', lastName: 'Lee (DVM)' },
      } as unknown as CreateOrderPayload

      const result = mapper.mapCreateOrderPayload(payloadWithParentheses, metadataMock)
      expect(result.ClientFirstName).toBe('Robert')
      expect(result.ClientLastName).toBe('Smith')
      expect(result.DoctorFirstName).toBe('Ann -A-')
      expect(result.DoctorLastName).toBe('Lee -DVM-')
      expect(result.PetName).toBe('Rex -2-')
    })

    it('should remove parentheses before truncating a client name', () => {
      const payloadLongWithParentheses = {
        ...payload,
        client: { ...payload.client, lastName: '(A long nickname) Montgomery Smith' },
      } as unknown as CreateOrderPayload

      const result = mapper.mapCreateOrderPayload(payloadLongWithParentheses, metadataMock)
      expect(result.ClientLastName).toBe('Montgomery Smith')
    })

    it('should truncate every name to the length Antech accepts', () => {
      const payloadWithLongNames = {
        ...payload,
        patient: { ...payload.patient, name: 'P'.repeat(33) },
        client: { ...payload.client, firstName: 'F'.repeat(21), lastName: 'L'.repeat(21) },
        veterinarian: {
          ...payload.veterinarian,
          firstName: 'D'.repeat(31),
          lastName: 'V'.repeat(31),
        },
      } as unknown as CreateOrderPayload

      const result = mapper.mapCreateOrderPayload(payloadWithLongNames, metadataMock)
      expect(result.ClientFirstName).toBe('F'.repeat(20))
      expect(result.ClientLastName).toBe('L'.repeat(20))
      expect(result.DoctorFirstName).toBe('D'.repeat(30))
      expect(result.DoctorLastName).toBe('V'.repeat(30))
      expect(result.PetName).toBe('P'.repeat(32))
    })

    it('should leave a name that is at its length limit whole', () => {
      const payloadAtLimit = {
        ...payload,
        patient: { ...payload.patient, name: 'P'.repeat(32) },
        client: { ...payload.client, firstName: 'F'.repeat(20), lastName: 'L'.repeat(20) },
        veterinarian: {
          ...payload.veterinarian,
          firstName: 'D'.repeat(30),
          lastName: 'V'.repeat(30),
        },
      } as unknown as CreateOrderPayload

      const result = mapper.mapCreateOrderPayload(payloadAtLimit, metadataMock)
      expect(result.ClientFirstName).toBe('F'.repeat(20))
      expect(result.ClientLastName).toBe('L'.repeat(20))
      expect(result.DoctorFirstName).toBe('D'.repeat(30))
      expect(result.DoctorLastName).toBe('V'.repeat(30))
      expect(result.PetName).toBe('P'.repeat(32))
    })

    it('should leave DoctorLastName unset when the veterinarian has no last name', () => {
      const payloadNoDoctorLastName = {
        ...payload,
        veterinarian: { ...payload.veterinarian, lastName: undefined },
      } as unknown as CreateOrderPayload

      const result = mapper.mapCreateOrderPayload(payloadNoDoctorLastName, metadataMock)
      expect(result.DoctorLastName).toBeUndefined()
    })

    it('should leave PetName unset when the patient has no name', () => {
      const payloadNoPetName = {
        ...payload,
        patient: { ...payload.patient, name: undefined },
      } as unknown as CreateOrderPayload

      const result = mapper.mapCreateOrderPayload(payloadNoPetName, metadataMock)
      expect(result.PetName).toBeUndefined()
    })

    it('should pass a null DoctorLastName and PetName through as null', () => {
      const payloadNullNames = {
        ...payload,
        patient: { ...payload.patient, name: null },
        veterinarian: { ...payload.veterinarian, lastName: null },
      } as unknown as CreateOrderPayload

      const result = mapper.mapCreateOrderPayload(payloadNullNames, metadataMock)
      expect(result.DoctorLastName).toBeNull()
      expect(result.PetName).toBeNull()
    })

    it('should send names that already fit exactly as given', () => {
      const payloadFitting = {
        ...payload,
        patient: { ...payload.patient, name: ' Rex  Jr ' },
        client: { ...payload.client, firstName: "Mary-Kate  O'Neil", lastName: 'Van  Dyke' },
        veterinarian: { ...payload.veterinarian, firstName: ' Ann', lastName: 'Lee  Smith ' },
      } as unknown as CreateOrderPayload

      const result = mapper.mapCreateOrderPayload(payloadFitting, metadataMock)
      expect(result.ClientFirstName).toBe("Mary-Kate  O'Neil")
      expect(result.ClientLastName).toBe('Van  Dyke')
      expect(result.DoctorFirstName).toBe(' Ann')
      expect(result.DoctorLastName).toBe('Lee  Smith ')
      expect(result.PetName).toBe(' Rex  Jr ')
    })
  })

  describe('extractClient()', () => {
    it('should extract ClientName and truncate if its too long', () => {
      const clientPayload = {
        id: '80ea84f3-86cf-4b56-a6be-2ff6c50d7274',
        firstName: 'Ashkan',
        lastName: 'EktesabiKhajooeikermani',
        isStaff: false,
      }

      const result = (mapper as any).extractClient(clientPayload)
      expect(result).toEqual({
        ClientID: '80ea84f3-86cf-4b56-a6be-2ff6c50d7274',
        ClientFirstName: 'Ashkan',
        ClientLastName: 'EktesabiKhajooeikerm',
      })
    })
  })

  describe('mapAntechV6TestGuide()', () => {
    const testGuide: AntechV6TestGuide = {
      TotalCount: 1086,
      LabResults: [
        {
          CodeID: '11629',
          ExtensionID: '550002',
          Description: 'Accuplex',
          MnemonicType: 'U',
          Alias: 'ACCUPLEX',
          Category: 'Infectious',
          ClientFacingDescription:
            'This is a canine vector-borne disease screening test for Heartworm (Ag), Lyme disease (includes screening for antibodies against two C6 peptides), E. canis, and A. phagocytophilum.',
          StiboMnemonics: 'AC100\nCAC100\nAVR50721\nAX\nIDX72440\nIDX72441\nAVR11081',
          Code: 'AC100',
          ReportingTitle: 'Accuplex',
          Schedule: '1-2 days',
          LabID: 1,
          SDFlag: 'Y',
          AOLFlag: 'Y',
          Price: 23.61,
          IdexxCode: '2889',
          FavoriteMnemonic: '',
          FavDisplayName: '',
          FavCustomID: 0,
          OrderCount: 0,
          ClinicID: '140039',
          Container: '',
          Specimen: '0.5 mL serum in red top or serum separator tube',
          SubTestCodeIDList: '6715,6718,6724,6727,6733,6784,6787,6790',
          SubTestCodeExtIDList: '5801,5802,5804,5805,5807,5832,5833,5834',
          SubTestCodeList:
            'Heartworm,Borrelia burgdorferi,E. Canis,Anaplasma phagocytophilum,Internal Use Only (HW Class),Instrument ID,BioCD Disc Type,BioCD Disc ID',
          Status: 'Active',
          HTEnabled: 'Y',
          POC_Mnemonic: '',
          AnalyzerID: '',
          Common: 'Y',
          POC_Flag: 'N',
          AcceptableSpecies: 'Canine',
          PreferredSpecimenRequirements: 'Serum',
          AcceptableSpecimenRequirements: 'EDTA plasma',
          RetentionStability: '7 days',
          SpecimenDefinition:
            'GV, GVG, L, LV, P, PO, R, RV, S, SS, SV, UNL, UNLV, UNR, UNRV, UNS, UNSS, UNW, UNYV, V, W, YV',
          POC_Id: '',
        },
        {
          CodeID: '52439',
          ExtensionID: '533555',
          Description: 'Adult Chem Lytes,CBC,O&P,Accuplex,SDMA',
          MnemonicType: 'P',
          Alias: '',
          Category: 'CBC Chemistry Profiles',
          ClientFacingDescription:
            'Wellness chemistry with electrolytes, SDMA for glomerular filtration rate estimation (see T1035), complete blood count, Accuplex for vector-borne disease screening (see AC100), and fecal analysis using zinc sulfate with centrifugation/flotation for ova and parasite detection (T805).',
          StiboMnemonics: 'AC535S',
          Code: 'AC535S',
          ReportingTitle: 'Adult Chem Lytes,CBC,O&P,Accuplex,SDMA',
          Schedule: '1-2 days',
          LabID: 1,
          SDFlag: 'Y',
          AOLFlag: 'Y',
          Price: 105.67,
          IdexxCode: '',
          FavoriteMnemonic: '',
          FavDisplayName: '',
          FavCustomID: 0,
          OrderCount: 0,
          ClinicID: '140039',
          Container: '',
          Specimen: '1.0 mL serum, 1.0 mL whole blood, and 5.0 grams feces',
          SubTestCodeIDList: '11629,12171,12288,12892,18926',
          SubTestCodeExtIDList: '502334,502840,503075,540086,550002',
          SubTestCodeList: 'AC100,SA665LYT,T1035,T330,T805',
          Status: 'Active',
          HTEnabled: '',
          POC_Mnemonic: '',
          AnalyzerID: '',
          Common: 'N',
          POC_Flag: 'N',
          AcceptableSpecies: '',
          PreferredSpecimenRequirements: '',
          AcceptableSpecimenRequirements: '',
          RetentionStability: '',
          SpecimenDefinition: '',
          POC_Id: '',
        },
      ],
    }

    it('should map the test guide to a Service list', () => {
      expect(mapper.mapAntechV6TestGuide(testGuide)).toEqual([
        {
          code: 'AC100',
          name: 'Accuplex',
          description:
            'This is a canine vector-borne disease screening test for Heartworm (Ag), Lyme disease (includes screening for antibodies against two C6 peptides), E. canis, and A. phagocytophilum.',
          category: 'Infectious',
          type: ServiceType.IN_HOUSE,
          price: 23.61,
          currency: 'USD',
        },
        {
          code: 'AC535S',
          name: 'Adult Chem Lytes,CBC,O&P,Accuplex,SDMA',
          description:
            'Wellness chemistry with electrolytes, SDMA for glomerular filtration rate estimation (see T1035), complete blood count, Accuplex for vector-borne disease screening (see AC100), and fecal analysis using zinc sulfate with centrifugation/flotation for ova and parasite detection (T805).',
          category: 'CBC Chemistry Profiles',
          type: ServiceType.IN_HOUSE,
          price: 105.67,
          currency: 'USD',
        },
      ])
    })
  })

  describe('mapAntechV6Result()', () => {
    const allResultsResponse: any = FileUtils.loadFile(
      path.join(
        __dirname,
        '..',
        '..',
        'test/api/LabResults/v6/GetAllResults/get-all-results_01.json',
      ),
    )

    it('should map Antech results to DMI results', () => {
      const antechV6Result: AntechV6Result = allResultsResponse[0]
      const result: Result = mapper.mapAntechV6Result(antechV6Result)
      expect(result).toEqual(
        expect.objectContaining({
          id: '279396659',
          orderId: '140039-ABC1708966466',
          accession: 'IREA00016889',
          status: ResultStatus.COMPLETED,
          testResults: expect.any(Array<TestResult>),
        }),
      )
      expect(result.testResults.length).toBeGreaterThan(0)
    })

    it('groups test results when the grouped test results flag is enabled', () => {
      ;(featureFlagProviderMock.isEnabled as jest.Mock).mockReturnValue(true)

      const unitCodeResults: AntechV6UnitCodeResult[] = [
        {
          OrderCode: 'PANEL1',
          UnitCodeExtID: 'PANEL1',
          UnitCodeDisplayName: 'Panel 1',
          ProfileDisplayName: 'Panel 1',
          ResultStatus: 'F',
          TestCodeResults: [
            {
              Test: 'A',
              TestCodeExtID: 'A',
              Result: '1.0',
              ResultStatus: 'F',
            },
          ],
        } as unknown as AntechV6UnitCodeResult,
        {
          OrderCode: 'PANEL1',
          UnitCodeExtID: 'PANEL1',
          UnitCodeDisplayName: 'Panel 1',
          ProfileDisplayName: 'Panel 1',
          ResultStatus: 'F',
          TestCodeResults: [
            {
              Test: 'B',
              TestCodeExtID: 'B',
              Result: '2.0',
              ResultStatus: 'F',
            },
          ],
        } as unknown as AntechV6UnitCodeResult,
      ]

      const result = mapper.mapAntechV6Result({
        ID: 1,
        ClinicAccessionID: 'order-1',
        LabAccessionID: 'lab-1',
        PendingTestCount: 0,
        TotalTestCount: 2,
        UnitCodeResults: unitCodeResults,
      } as AntechV6Result)

      expect(result.testResults.length).toBe(1)
      expect(result.testResults[0].items.length).toBe(2)
    })

    it('uses legacy test result extraction when the grouped test results flag is disabled', () => {
      ;(featureFlagProviderMock.isEnabled as jest.Mock).mockImplementation(
        (flag: string) => flag !== ANTECH_V6_GROUPED_TEST_RESULTS_FLAG,
      )

      const unitCodeResults: AntechV6UnitCodeResult[] = [
        {
          OrderCode: 'PANEL1',
          UnitCodeExtID: 'PANEL1',
          UnitCodeDisplayName: 'Panel 1',
          ProfileDisplayName: 'Panel 1',
          ResultStatus: 'F',
          TestCodeResults: [
            {
              Test: 'A',
              TestCodeExtID: 'A',
              Result: '1.0',
              ResultStatus: 'F',
            },
          ],
        } as unknown as AntechV6UnitCodeResult,
        {
          OrderCode: 'PANEL1',
          UnitCodeExtID: 'PANEL1',
          UnitCodeDisplayName: 'Panel 1',
          ProfileDisplayName: 'Panel 1',
          ResultStatus: 'F',
          TestCodeResults: [
            {
              Test: 'B',
              TestCodeExtID: 'B',
              Result: '2.0',
              ResultStatus: 'F',
            },
          ],
        } as unknown as AntechV6UnitCodeResult,
      ]

      const result = mapper.mapAntechV6Result({
        ID: 1,
        ClinicAccessionID: 'order-1',
        LabAccessionID: 'lab-1',
        PendingTestCount: 0,
        TotalTestCount: 2,
        UnitCodeResults: unitCodeResults,
      } as AntechV6Result)

      expect(result.testResults.length).toBe(2)
    })

    it('defaults to legacy test result extraction when no feature flag provider is set', () => {
      const localMapper = new AntechV6Mapper()
      const unitCodeResults: AntechV6UnitCodeResult[] = [
        {
          OrderCode: 'PANEL1',
          UnitCodeExtID: 'PANEL1',
          UnitCodeDisplayName: 'Panel 1',
          ProfileDisplayName: 'Panel 1',
          ResultStatus: 'F',
          TestCodeResults: [
            {
              Test: 'A',
              TestCodeExtID: 'A',
              Result: '1.0',
              ResultStatus: 'F',
            },
          ],
        } as unknown as AntechV6UnitCodeResult,
        {
          OrderCode: 'PANEL1',
          UnitCodeExtID: 'PANEL1',
          UnitCodeDisplayName: 'Panel 1',
          ProfileDisplayName: 'Panel 1',
          ResultStatus: 'F',
          TestCodeResults: [
            {
              Test: 'B',
              TestCodeExtID: 'B',
              Result: '2.0',
              ResultStatus: 'F',
            },
          ],
        } as unknown as AntechV6UnitCodeResult,
      ]

      const result = localMapper.mapAntechV6Result({
        ID: 1,
        ClinicAccessionID: 'order-1',
        LabAccessionID: 'lab-1',
        PendingTestCount: 0,
        TotalTestCount: 2,
        UnitCodeResults: unitCodeResults,
      } as AntechV6Result)

      expect(result.testResults.length).toBe(2)
    })

    it('should map orphan results', () => {
      const orphanResult: AntechV6Result = {
        ID: 1324,
        LabAccessionID: 'XXXXX',
        ClinicAccessionID: '',
        OrderStatus: wireStatus('Final'),
        UnitCodeResults: [],
        Pet: {
          Id: '',
          Name: 'Bruce',
        },
        Client: {
          Id: '',
          FirstName: '',
          LastName: '',
        },
        Doctor: {
          Id: '',
          FirstName: 'Not Stated',
        },
      }
      const result: Result = mapper.mapAntechV6Result(orphanResult)
      expect(result).toHaveProperty('order')
      expect(result.order).toEqual(
        expect.objectContaining({
          externalId: 'XXXXX',
          status: 'COMPLETED',
          patient: expect.any(Object),
          client: expect.any(Object),
          veterinarian: expect.any(Object),
        }),
      )
    })

    it('should parse Doctor names correctly', () => {
      const orphanResult: AntechV6Result = {
        ID: 1324,
        LabAccessionID: 'XXXXX',
        ClinicAccessionID: '',
        OrderStatus: wireStatus('Final'),
        UnitCodeResults: [],
        Pet: {
          Id: '',
          Name: 'Bruce',
        },
        Client: {
          Id: '',
          FirstName: '',
          LastName: '',
        },
        Doctor: {
          Id: '',
          LastName: 'Doe',
          FirstName: 'John',
        },
      }
      const result: Result = mapper.mapAntechV6Result(orphanResult)
      expect(result).toHaveProperty('order')
      expect(result.order).toEqual(
        expect.objectContaining({
          veterinarian: {
            firstName: 'John',
            lastName: 'Doe',
          },
        }),
      )
    })

    it('should map the order status of an orphan result from the string Antech sends', () => {
      const orphanResult: AntechV6Result = JSON.parse(
        `{"ID":1325,"LabAccessionID":"XXXXX","ClinicAccessionID":"","OrderStatus":"Partial","UnitCodeResults":[],"Pet":{"Id":"","Name":"Bruce"},"Client":{"Id":"","FirstName":"","LastName":""},"Doctor":{"Id":"","FirstName":"Not Stated"}}`,
      )
      const result: Result = mapper.mapAntechV6Result(orphanResult)
      expect(result).toHaveProperty('order')
      expect(result.order).toEqual(
        expect.objectContaining({
          externalId: 'XXXXX',
          status: OrderStatus.PARTIAL,
        }),
      )
    })

    it('should default an unknown OrderStatus on an orphan result and name the lab accession in the warning', () => {
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
      try {
        const orphanResult: AntechV6Result = JSON.parse(
          `{"ID":1326,"LabAccessionID":"LAB-ORPHAN","ClinicAccessionID":"","OrderStatus":"Bogus","UnitCodeResults":[],"Pet":{"Id":"","Name":"Bruce"},"Client":{"Id":"","FirstName":"","LastName":""},"Doctor":{"Id":"","FirstName":"Not Stated"}}`,
        )
        const result: Result = mapper.mapAntechV6Result(orphanResult)
        expect(result.order?.status).toBe(OrderStatus.SUBMITTED)
        expect(warnSpy).toHaveBeenCalledTimes(1)
        expect(warnSpy.mock.calls[0][0]).toEqual(expect.stringContaining('LAB-ORPHAN'))
      } finally {
        warnSpy.mockRestore()
      }
    })
  })

  describe('mapAntechV6UnitCodeResult()', () => {
    const allResultsResponse: any = FileUtils.loadFile(
      path.join(
        __dirname,
        '..',
        '..',
        'test/api/LabResults/v6/GetAllResults/get-all-results_01.json',
      ),
    )

    const allResultsResponseNew: any = FileUtils.loadFile(
      path.join(
        __dirname,
        '..',
        '..',
        'test/api/LabResults/v6/GetAllResults/get-all-results_03.json',
      ),
    )

    const cbcResultsResponse: any = FileUtils.loadFile(
      path.join(
        __dirname,
        '..',
        '..',
        'test/api/LabResults/v6/GetAllResults/get-all-results_cbc.json',
      ),
    )

    const thyroidResultsResponse_1: any = FileUtils.loadFile(
      path.join(
        __dirname,
        '..',
        '..',
        'test/api/LabResults/v6/ThyroidProfile/get-all-results_thyroid_1.json',
      ),
    )

    const thyroidResultsResponse_2: any = FileUtils.loadFile(
      path.join(
        __dirname,
        '..',
        '..',
        'test/api/LabResults/v6/ThyroidProfile/get-all-results_thyroid_2.json',
      ),
    )

    const thyroidResultsResponse_3: any = FileUtils.loadFile(
      path.join(
        __dirname,
        '..',
        '..',
        'test/api/LabResults/v6/ThyroidProfile/get-all-results_thyroid_3.json',
      ),
    )

    const thyroidResultsResponse_4: any = FileUtils.loadFile(
      path.join(
        __dirname,
        '..',
        '..',
        'test/api/LabResults/v6/ThyroidProfile/get-all-results_thyroid_4.json',
      ),
    )

    it('should map Antech order code results to DMI test results', () => {
      const unitCodeResult: AntechV6UnitCodeResult = allResultsResponseNew[0].UnitCodeResults[0]
      const testResult: TestResult = mapper.mapAntechV6UnitCodeResult(unitCodeResult, 0)
      expect(testResult).toEqual({
        seq: 0,
        code: 'BANT805',
        name: 'Banfield Ova and Parasite',
        items: expect.any(Array<TestResultItem>),
      })
      expect(testResult.items.length).toBeGreaterThan(0)
    })

    it('should map Antech unit code to DMI test results when they come without order code', () => {
      const unitCodeResult: AntechV6UnitCodeResult = allResultsResponse[0].UnitCodeResults[0]
      const testResult: TestResult = mapper.mapAntechV6UnitCodeResult(unitCodeResult, 0)
      expect(testResult).toEqual({
        seq: 0,
        code: '502020',
        name: 'Alkaline Phosphatase',
        items: expect.any(Array<TestResultItem>),
      })
    })

    it('should sort unit code results in the order they are received', () => {
      for (const resultResponse of allResultsResponse) {
        for (const unitCodeResult of resultResponse.UnitCodeResults) {
          const testResult: TestResult = mapper.mapAntechV6UnitCodeResult(unitCodeResult, 0)
          expect(testResult.items).toHaveLength(unitCodeResult.TestCodeResults.length)
          for (const [idx, item] of testResult.items.entries()) {
            const indexInResponse = unitCodeResult.TestCodeResults.findIndex(
              (r) => r.TestCodeExtID === item.code,
            )
            expect(item.seq).toBe(indexInResponse)
            expect(idx).toBe(indexInResponse)
          }
        }
      }
    })

    it('should sort Heska CBC unit code results in a specific order', () => {
      for (const resultResponse of cbcResultsResponse) {
        for (const unitCodeResult of resultResponse.UnitCodeResults) {
          const testResult: TestResult = mapper.mapAntechV6UnitCodeResult(unitCodeResult, 0)
          expect(testResult.items).toHaveLength(unitCodeResult.TestCodeResults.length)
          for (const [idx, item] of testResult.items.entries()) {
            const indexInResponse = TEST_RESULT_SEQUENCING_MAP[unitCodeResult.OrderCode].indexOf(
              item.name,
            )
            expect(item.seq).toBe(indexInResponse)
            expect(idx).toBe(indexInResponse)
          }
        }
      }
    })

    it('should correctly map Thyroid Profile results items when first received', () => {
      ;(featureFlagProviderMock.isEnabled as jest.Mock).mockReturnValue(true)

      const thyroidProfileResult: AntechV6Result = thyroidResultsResponse_1[0]
      const result: Result = mapper.mapAntechV6Result(thyroidProfileResult)
      expect(result).toEqual(
        expect.objectContaining({
          id: '305580024',
          orderId: '7092-VOY-37157652213',
          accession: 'DLEA00533798',
          status: ResultStatus.PENDING,
          testResults: expect.any(Array<TestResult>),
        }),
      )
      expect(result.testResults.length).toBe(1)
      expect(result.testResults[0].code).toBe('SA380')
      expect(result.testResults[0].name).toBe('Thyroid Profile 3')
      expect(result.testResults[0]).toEqual({
        seq: 0,
        code: 'SA380',
        name: 'Thyroid Profile 3',
        items: [],
      })
    })

    it('should correctly map Thyroid Profile results items when received for the second time', () => {
      ;(featureFlagProviderMock.isEnabled as jest.Mock).mockReturnValue(true)

      const thyroidProfileResult: AntechV6Result = thyroidResultsResponse_2[0]
      const result: Result = mapper.mapAntechV6Result(thyroidProfileResult)
      expect(result).toEqual(
        expect.objectContaining({
          id: '305580024',
          orderId: '7092-VOY-37157652213',
          accession: 'DLEA00533798',
          status: ResultStatus.PARTIAL,
          testResults: expect.any(Array<TestResult>),
        }),
      )
      expect(result.testResults.length).toBe(1)
      expect(result.testResults[0].code).toBe('SA380')
      expect(result.testResults[0].name).toBe('Thyroid Profile 3')
      expect(result.testResults[0]).toEqual({
        seq: 0,
        code: 'SA380',
        name: 'Thyroid Profile 3',
        items: expect.arrayContaining([
          expect.objectContaining({
            code: '4001',
            name: 'TSH',
            status: 'DONE',
            seq: 0,
          }),
        ]),
      })
      expect(result.testResults[0].items.length).toBe(1)
    })

    it('should correctly map Thyroid Profile results items when received for the third time', () => {
      ;(featureFlagProviderMock.isEnabled as jest.Mock).mockReturnValue(true)

      const thyroidProfileResult: AntechV6Result = thyroidResultsResponse_3[0]
      const result: Result = mapper.mapAntechV6Result(thyroidProfileResult)
      expect(result).toEqual(
        expect.objectContaining({
          id: '305580024',
          orderId: '7092-VOY-37157652213',
          accession: 'DLEA00533798',
          status: ResultStatus.PARTIAL,
          testResults: expect.any(Array<TestResult>),
        }),
      )
      expect(result.testResults.length).toBe(1)
      expect(result.testResults[0].code).toBe('SA380')
      expect(result.testResults[0].name).toBe('Thyroid Profile 3')
      expect(result.testResults[0].items.length).toBe(2)
      expect(result.testResults[0].items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: '4001',
            name: 'TSH',
            status: 'DONE',
          }),
          expect.objectContaining({
            code: '4022',
            name: 'T4',
            status: 'DONE',
          }),
        ]),
      )
    })

    it('should correctly map Thyroid Profile results items when received for the fourth time', () => {
      ;(featureFlagProviderMock.isEnabled as jest.Mock).mockReturnValue(true)

      const thyroidProfileResult: AntechV6Result = thyroidResultsResponse_4[0]
      const result: Result = mapper.mapAntechV6Result(thyroidProfileResult)
      expect(result).toEqual(
        expect.objectContaining({
          id: '305580024',
          orderId: '7092-VOY-37157652213',
          accession: 'DLEA00533798',
          status: ResultStatus.COMPLETED,
          testResults: expect.any(Array<TestResult>),
        }),
      )
      expect(result.testResults.length).toBe(1)
      expect(result.testResults[0].code).toBe('SA380')
      expect(result.testResults[0].name).toBe('Thyroid Profile 3')
      expect(result.testResults[0].items.length).toBe(3)
      expect(result.testResults[0].items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: '4001',
            name: 'TSH',
            status: 'DONE',
          }),
          expect.objectContaining({
            code: '6386',
            name: 'Free T4 Equilibrium Dialysis',
            status: 'DONE',
          }),
          expect.objectContaining({
            code: '4022',
            name: 'T4',
            status: 'DONE',
          }),
        ]),
      )
    })
  })

  describe('mapAntechV6TestCodeResult()', () => {
    it('should map numeric test code results', () => {
      const testCodeResult = {
        TestCodeID: '1533',
        TestCodeResultID: '7533583972',
        Result: '3.3',
        Range: '2.5-3.9',
        TestCodeExtID: '1016',
        Test: 'ALBUMIN',
        Unit: 'g/dL',
        Min: '0',
        Max: '8',
        UnitCodeID: '800599069',
        ReportComments: [],
      }
      expect(mapper.mapAntechV6TestCodeResult(testCodeResult, 0)).toEqual({
        seq: 0,
        code: '1016',
        name: 'ALBUMIN',
        status: 'DONE',
        valueQuantity: {
          value: 3.3,
          units: 'g/dL',
        },
        units: 'g/dL',
        referenceRange: [
          {
            type: ReferenceRangeType.NORMAL,
            text: '2.5-3.9',
            low: 2.5,
            high: 3.9,
          },
        ],
      })
    })
    it('should map numeric test code results with abnormal flags', () => {
      const testCodeResult = {
        TestCodeID: '1524',
        TestCodeResultID: '7533583981',
        AbnormalFlag: AntechV6AbnormalFlag.HIGH,
        Result: '128',
        Range: '6-102',
        TestCodeExtID: '1010',
        Test: 'Alk Phosphatase',
        Unit: 'IU/L',
        Min: '2',
        Max: '1000',
        UnitCodeID: '800599071',
        ReportComments: [],
      }
      expect(mapper.mapAntechV6TestCodeResult(testCodeResult, 0)).toEqual({
        seq: 0,
        code: '1010',
        name: 'Alk Phosphatase',
        status: 'DONE',
        valueQuantity: {
          value: 128,
          units: 'IU/L',
        },
        units: 'IU/L',
        interpretation: {
          code: TestResultItemInterpretationCode.HIGH,
          text: 'H',
        },
        referenceRange: [
          {
            type: ReferenceRangeType.NORMAL,
            text: '6-102',
            low: 6,
            high: 102,
          },
        ],
      })
    })
    it('should map non-numeric test code results', () => {
      const testCodeResult = {
        TestCodeID: '17206',
        TestCodeResultID: '7533583970',
        AbnormalFlag: AntechV6AbnormalFlag.POSITIVE,
        Result: 'POSITIVE',
        TestCodeExtID: '9981',
        Test: 'Renal Tech Prediction',
        Comments:
          "This patient's RenalTech status indicates that it will develop chronic\nkidney disease within the next 24 months with greater than 95%\naccuracy.\n \nSuggested Follow-Up:\nWithin the next 3 months, and every 3-6 months thereafter, perform a\ncomplete evaluation of kidney function to evaluate the patient's\nprogression toward developing chronic kidney disease. It is\nrecommended that a minimum database including a chemistry panel, CBC,\nand urinalysis are performed.\n \nAdditional diagnostic testing and imaging should also be considered to\ninvestigate for comorbidities and underlying conditions that may\ncontribute to the development of chronic kidney disease, including\nhyperthyroidism, diabetes mellitus, cardiomyopathy, and systemic\nhypertension.\n \nThe International Renal Interest Society (IRIS) has guidelines for the\ndiagnosis, staging, and treatment of chronic kidney disease.\n \nVisit the website http://iris-kidney.com/ for more details.\n \nFor more information, please see: https://antechdiagnostics.com/RenalT\nech",
        UnitCodeID: '800599067',
        ReportComments: [],
      }
      expect(mapper.mapAntechV6TestCodeResult(testCodeResult, 0)).toEqual({
        seq: 0,
        code: '9981',
        name: 'Renal Tech Prediction',
        status: 'DONE',
        valueString: 'POSITIVE',
        interpretation: {
          code: TestResultItemInterpretationCode.POSITIVE,
          text: 'P',
        },
        notes:
          "This patient's RenalTech status indicates that it will develop chronic\nkidney disease within the next 24 months with greater than 95%\naccuracy.\n \nSuggested Follow-Up:\nWithin the next 3 months, and every 3-6 months thereafter, perform a\ncomplete evaluation of kidney function to evaluate the patient's\nprogression toward developing chronic kidney disease. It is\nrecommended that a minimum database including a chemistry panel, CBC,\nand urinalysis are performed.\n \nAdditional diagnostic testing and imaging should also be considered to\ninvestigate for comorbidities and underlying conditions that may\ncontribute to the development of chronic kidney disease, including\nhyperthyroidism, diabetes mellitus, cardiomyopathy, and systemic\nhypertension.\n \nThe International Renal Interest Society (IRIS) has guidelines for the\ndiagnosis, staging, and treatment of chronic kidney disease.\n \nVisit the website http://iris-kidney.com/ for more details.\n \nFor more information, please see: https://antechdiagnostics.com/RenalT\nech",
      })
    })
    it('should map non-finite reference ranges', () => {
      const testCodeResult = {
        TestCodeID: '17733',
        TestCodeResultID: '7533583926',
        Result: '13.8',
        Range: '<15.0',
        TestCodeExtID: '3575',
        Test: 'SDMA',
        Unit: 'UG/dL',
        UnitCodeID: '800599065',
        ReportComments: [],
      }
      expect(mapper.mapAntechV6TestCodeResult(testCodeResult, 0)).toEqual({
        seq: 0,
        code: '3575',
        name: 'SDMA',
        status: 'DONE',
        valueQuantity: {
          value: 13.8,
          units: 'UG/dL',
        },
        units: 'UG/dL',
        referenceRange: [
          {
            type: ReferenceRangeType.NORMAL,
            text: '<15.0',
            high: 15,
          },
        ],
      })
    })
    it('should preserve the unit for non-numeric (comparator) results', () => {
      const testCodeResult = {
        TestCodeID: '51001',
        TestCodeResultID: '7533583999',
        Result: '< 20',
        Range: '0-229',
        TestCodeExtID: '51001',
        Test: 'ALP',
        Unit: 'U/l',
        UnitCodeID: '800599099',
        ReportComments: [],
      }
      expect(mapper.mapAntechV6TestCodeResult(testCodeResult, 0)).toEqual({
        seq: 0,
        code: '51001',
        name: 'ALP',
        status: 'DONE',
        valueString: '< 20',
        units: 'U/l',
        referenceRange: [
          {
            type: ReferenceRangeType.NORMAL,
            text: '0-229',
            low: 0,
            high: 229,
          },
        ],
      })
    })
    it('should omit units when Antech sends no Unit', () => {
      const testCodeResult = {
        TestCodeID: '51100',
        TestCodeResultID: '7533584000',
        Result: '1.2',
        Range: '',
        TestCodeExtID: '51100',
        Test: 'Na/K',
        UnitCodeID: '800599100',
        ReportComments: [],
      }
      const result = mapper.mapAntechV6TestCodeResult(testCodeResult, 0)
      expect(result).not.toHaveProperty('units')
    })
    it('should omit units when Antech sends an empty Unit', () => {
      const testCodeResult = {
        TestCodeID: '51101',
        TestCodeResultID: '7533584001',
        Result: '****',
        TestCodeExtID: '51101',
        Test: 'Est Osm',
        Unit: '',
        UnitCodeID: '800599101',
        ReportComments: [],
      }
      const result = mapper.mapAntechV6TestCodeResult(testCodeResult, 0)
      expect(result).not.toHaveProperty('units')
    })
  })

  describe('mapAntechV6OrderStatus()', () => {
    // Parsed from JSON text, as the wire delivers it: OrderStatus is the string Antech sends.
    const labOrderStatus = (orderStatus: string): AntechV6LabOrderStatus =>
      JSON.parse(
        `{"ClinicAccessionID":"ACC-1","OrderDate":"2024-03-27T06:42:58","CreatedDate":"2024-03-27T06:42:58","OrderStatus":${JSON.stringify(orderStatus)},"LabAccessionID":"LAB-1","LabTests":[{"CodeType":"U","CodeID":12687,"Mnemonic":"SA804","DisplayName":"Chemistry Panel w/SDMA","Price":49.51}],"AddOnTests":[]}`,
      )

    let warnSpy: jest.SpyInstance

    beforeEach(() => {
      warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
    })

    afterEach(() => {
      warnSpy.mockRestore()
    })

    const canonical: Array<[string, OrderStatus]> = [
      ['Draft', OrderStatus.ACCEPTED],
      ['Submitted', OrderStatus.SUBMITTED],
      ['Received', OrderStatus.SUBMITTED],
      ['In Progress', OrderStatus.SUBMITTED],
      ['Partial', OrderStatus.PARTIAL],
      ['Resulted', OrderStatus.COMPLETED],
      ['Final', OrderStatus.COMPLETED],
      ['Expired', OrderStatus.CANCELLED],
      ['Canceled', OrderStatus.CANCELLED],
    ]

    it.each(canonical)("should map Antech OrderStatus '%s' to %s", (wire, expected) => {
      expect(mapper.mapAntechV6OrderStatus(labOrderStatus(wire)).status).toBe(expected)
    })

    // A status dropped from the table would still come out SUBMITTED through the default, but
    // with a warning: this is what tells the two apart.
    it.each(canonical)("should not log a warning for Antech OrderStatus '%s'", (wire) => {
      mapper.mapAntechV6OrderStatus(labOrderStatus(wire))
      expect(warnSpy).not.toHaveBeenCalled()
    })

    it.each([
      ['In progress', OrderStatus.SUBMITTED],
      ['FINAL', OrderStatus.COMPLETED],
      [' Final ', OrderStatus.COMPLETED],
      ['canceled', OrderStatus.CANCELLED],
    ])(
      "should map the variation '%s' like its canonical spelling, to %s, without a warning",
      (wire, expected) => {
        expect(mapper.mapAntechV6OrderStatus(labOrderStatus(wire)).status).toBe(expected)
        expect(warnSpy).not.toHaveBeenCalled()
      },
    )

    it('should map the accession and the ordered tests', () => {
      expect(mapper.mapAntechV6OrderStatus(labOrderStatus('Partial'))).toEqual({
        externalId: 'ACC-1',
        status: OrderStatus.PARTIAL,
        tests: [{ code: 'SA804' }],
        editable: false,
      })
    })

    it('should default an unknown OrderStatus to SUBMITTED and log a warning naming it', () => {
      expect(mapper.mapAntechV6OrderStatus(labOrderStatus('Bogus')).status).toBe(
        OrderStatus.SUBMITTED,
      )
      expect(warnSpy).toHaveBeenCalledTimes(1)
      const [message] = warnSpy.mock.calls[0]
      expect(message).toEqual(expect.stringContaining('Bogus'))
      expect(message).toEqual(expect.stringContaining('ACC-1'))
      expect(message).toEqual(expect.stringContaining(OrderStatus.SUBMITTED))
    })

    // An object-literal table would answer these from its prototype instead of missing.
    it.each(['constructor', '__proto__'])(
      "should default the prototype key '%s' to SUBMITTED and log a warning naming it",
      (wire) => {
        expect(mapper.mapAntechV6OrderStatus(labOrderStatus(wire)).status).toBe(
          OrderStatus.SUBMITTED,
        )
        expect(warnSpy).toHaveBeenCalledTimes(1)
        const [message] = warnSpy.mock.calls[0]
        expect(message).toEqual(expect.stringContaining(wire))
        expect(message).toEqual(expect.stringContaining('ACC-1'))
      },
    )

    it('should default a missing OrderStatus to SUBMITTED and log a warning naming the order', () => {
      const withoutStatus: AntechV6LabOrderStatus = JSON.parse(
        `{"ClinicAccessionID":"ACC-2","OrderDate":"2024-03-27T06:42:58","CreatedDate":"2024-03-27T06:42:58","LabAccessionID":"LAB-2","LabTests":[],"AddOnTests":[]}`,
      )
      expect(mapper.mapAntechV6OrderStatus(withoutStatus).status).toBe(OrderStatus.SUBMITTED)
      expect(warnSpy).toHaveBeenCalledTimes(1)
      expect(warnSpy.mock.calls[0][0]).toEqual(expect.stringContaining('ACC-2'))
    })
  })

  describe('mapAntechV6ResultStatus()', () => {
    it('should map pet/client/doctor correctly', () => {
      expect(
        mapper.mapAntechV6ResultStatus({
          Pet: {
            Id: '2147305531',
            Name: 'JOJO',
          },
          Client: {
            Id: 'BAC0LWT',
            FirstName: 'Joy',
            LastName: 'Hua',
          },
          Doctor: {
            Id: '',
            FirstName: 'foo',
            LastName: 'bar',
          },
          SpeciesID: 42,
          BreedID: 650,
        } as unknown as AntechV6LabResultStatus),
      ).toEqual(
        expect.objectContaining({
          patient: expect.objectContaining({
            name: 'JOJO',
          }),
          client: expect.objectContaining({
            firstName: 'Joy',
            lastName: 'Hua',
          }),
          veterinarian: expect.objectContaining({
            firstName: 'foo',
            lastName: 'bar',
          }),
        }),
      )

      expect(
        mapper.mapAntechV6ResultStatus({
          Pet: {
            Id: '2147301908',
            Name: 'PETRIE PETEY',
          },
          Client: {
            Id: 'BAC0213',
            FirstName: 'Lynda',
            LastName: 'Hutchinson-Hinderer',
          },
          Doctor: {
            Id: '',
            FirstName: '',
            LastName: '',
          },
          SpeciesID: 41,
          BreedID: 650,
        } as unknown as AntechV6LabResultStatus),
      ).toEqual(
        expect.objectContaining({
          patient: expect.objectContaining({
            name: 'PETRIE PETEY',
            identifier: [
              {
                system: 'pims:patient:id',
                value: '2147301908',
              },
            ],
          }),
          client: expect.objectContaining({
            firstName: 'Lynda',
            lastName: 'Hutchinson-Hinderer',
            identifier: [
              {
                system: 'pims:client:id',
                value: 'BAC0213',
              },
            ],
          }),
          veterinarian: expect.objectContaining({
            firstName: '',
            lastName: '',
          }),
        }),
      )
    })
  })

  describe('extractResultStatus', () => {
    let mapper: AntechV6Mapper

    beforeEach(() => {
      mapper = new AntechV6Mapper()
    })

    const thyroidResultsResponse_1: any = FileUtils.loadFile(
      path.join(
        __dirname,
        '..',
        '..',
        'test/api/LabResults/v6/ThyroidProfile/get-all-results_thyroid_1.json',
      ),
    )

    const thyroidResultsResponse_2: any = FileUtils.loadFile(
      path.join(
        __dirname,
        '..',
        '..',
        'test/api/LabResults/v6/ThyroidProfile/get-all-results_thyroid_2.json',
      ),
    )

    const thyroidResultsResponse_3: any = FileUtils.loadFile(
      path.join(
        __dirname,
        '..',
        '..',
        'test/api/LabResults/v6/ThyroidProfile/get-all-results_thyroid_3.json',
      ),
    )

    const thyroidResultsResponse_4: any = FileUtils.loadFile(
      path.join(
        __dirname,
        '..',
        '..',
        'test/api/LabResults/v6/ThyroidProfile/get-all-results_thyroid_4.json',
      ),
    )

    it('should return REVISED if the result is corrected', () => {
      const result: AntechV6Result = { Corrected: 'C' } as AntechV6Result
      expect(mapper.extractResultStatus(result)).toBe(ResultStatus.REVISED)
    })

    it('should return PARTIAL if there are pending tests', () => {
      const result: AntechV6Result = { PendingTestCount: 2, TotalTestCount: 5 } as AntechV6Result
      expect(mapper.extractResultStatus(result)).toBe(ResultStatus.PARTIAL)
    })

    it('should return COMPLETED if there are no pending tests', () => {
      const result: AntechV6Result = { PendingTestCount: 0, TotalTestCount: 5 } as AntechV6Result
      expect(mapper.extractResultStatus(result)).toBe(ResultStatus.COMPLETED)
    })

    it('should return COMPLETED if TotalTestCount is 0', () => {
      const result: AntechV6Result = { PendingTestCount: 0, TotalTestCount: 0 } as AntechV6Result
      expect(mapper.extractResultStatus(result)).toBe(ResultStatus.COMPLETED)
    })

    it('should handle undefined PendingTestCount and TotalTestCount safely', () => {
      const result: AntechV6Result = {
        PendingTestCount: undefined,
        TotalTestCount: undefined,
      } as AntechV6Result
      expect(mapper.extractResultStatus(result)).toBe(ResultStatus.COMPLETED)

      const result_1: AntechV6Result = {
        PendingTestCount: undefined,
        TotalTestCount: 2,
      } as AntechV6Result
      expect(mapper.extractResultStatus(result_1)).toBe(ResultStatus.COMPLETED)

      const result_2: AntechV6Result = {
        PendingTestCount: 2,
        TotalTestCount: undefined,
      } as AntechV6Result
      expect(mapper.extractResultStatus(result_2)).toBe(ResultStatus.PENDING)
    })

    it('should return PARTIAL if there are pending tests after filtering completed tests without results', () => {
      const mockResult: AntechV6Result = {
        PendingTestCount: 1,
        TotalTestCount: 4,
        UnitCodeResults: [
          {
            UnitCodeExtID: '',
            OrderCode: 'SA380',
            UnitCodeDisplayName: 'T1',
            ProfileDisplayName: 'Thyroid Profile 1',
            TestCodeResults: [],
            ResultStatus: 'F',
          },
          {
            UnitCodeExtID: '',
            OrderCode: 'SA380',
            UnitCodeDisplayName: 'T2',
            ProfileDisplayName: 'Thyroid Profile 2',
            TestCodeResults: [],
            ResultStatus: 'I',
          },
          {
            UnitCodeExtID: '',
            OrderCode: 'SA380',
            UnitCodeDisplayName: 'T3',
            ProfileDisplayName: 'Thyroid Profile 3',
            TestCodeResults: [],
            ResultStatus: 'F',
          },
          {
            UnitCodeExtID: '',
            OrderCode: 'SA380',
            UnitCodeDisplayName: 'T4',
            ProfileDisplayName: 'Thyroid Profile 4',
            TestCodeResults: [
              {
                /* Non-empty test result */
              },
            ],
            ResultStatus: 'F',
          },
        ],
      } as unknown as AntechV6Result

      expect(mapper.extractResultStatus(mockResult)).toBe(ResultStatus.PARTIAL)
    })

    it('should return PENDING if PendingTestCount is equal to TotalTestCount after filtering completed tests without results', () => {
      const mockResult: AntechV6Result = {
        PendingTestCount: 1,
        TotalTestCount: 3,
        UnitCodeResults: [
          {
            UnitCodeExtID: '',
            OrderCode: 'SA380',
            UnitCodeDisplayName: 'T1',
            ProfileDisplayName: 'Thyroid Profile 1',
            TestCodeResults: [],
            ResultStatus: 'F',
          },
          {
            UnitCodeExtID: '',
            OrderCode: 'SA380',
            UnitCodeDisplayName: 'T2',
            ProfileDisplayName: 'Thyroid Profile 2',
            TestCodeResults: [],
            ResultStatus: 'I',
          },
          {
            UnitCodeExtID: '',
            OrderCode: 'SA380',
            UnitCodeDisplayName: 'T3',
            ProfileDisplayName: 'Thyroid Profile 3',
            TestCodeResults: [],
            ResultStatus: 'F',
          },
        ],
      } as unknown as AntechV6Result

      expect(mapper.extractResultStatus(mockResult)).toBe(ResultStatus.PENDING)
    })

    it('should return COMPLETED if TotalTestCount is adjusted to 0 after filtering completed tests without results', () => {
      const mockResult: AntechV6Result = {
        PendingTestCount: 0,
        TotalTestCount: 2,
        UnitCodeResults: [
          {
            UnitCodeExtID: '',
            OrderCode: 'SA380',
            UnitCodeDisplayName: 'T1',
            ProfileDisplayName: 'Thyroid Profile 1',
            TestCodeResults: [],
            ResultStatus: 'F',
          },
          {
            UnitCodeExtID: '',
            OrderCode: 'SA380',
            UnitCodeDisplayName: 'T3',
            ProfileDisplayName: 'Thyroid Profile 3',
            TestCodeResults: [],
            ResultStatus: 'F',
          },
        ],
      } as unknown as AntechV6Result

      expect(mapper.extractResultStatus(mockResult)).toBe(ResultStatus.COMPLETED)
    })

    it('should not filter COMPLETED tests with results', () => {
      const mockResult: AntechV6Result = {
        PendingTestCount: 1,
        TotalTestCount: 2,
        UnitCodeResults: [
          {
            UnitCodeExtID: '',
            OrderCode: 'SA380',
            UnitCodeDisplayName: 'T1',
            ProfileDisplayName: 'Thyroid Profile 1',
            TestCodeResults: [
              {
                /* Non-empty test result */
              },
            ],
            ResultStatus: 'F',
          },
          {
            UnitCodeExtID: '',
            OrderCode: 'SA380',
            UnitCodeDisplayName: 'T2',
            ProfileDisplayName: 'Thyroid Profile 2',
            TestCodeResults: [],
            ResultStatus: 'I',
          },
        ],
      } as unknown as AntechV6Result

      expect(mapper.extractResultStatus(mockResult)).toBe(ResultStatus.PARTIAL)
    })
  })
})

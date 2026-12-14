import type { WebMCP } from '@mcp-b/webmcp-polyfill'
import { useModelStore } from '@/stores/modelStore'
import { useProjectStore } from '@/stores/projectStore'
import {
  buildCabinetScene,
  buildStationScene,
  buildTrackScene,
  type CabinetRow,
  type StationConfig,
  type TrackConfig
} from '@/services/generate'
import { fail, ok } from './shared'
import { getSceneManager } from '@/three/sceneManagerRef'

const boardSchema = {
  type: 'array',
  maxItems: 16,
  items: {
    type: 'object',
    required: ['typeName', 'modelId'],
    properties: {
      typeName: { type: 'string', maxLength: 40, description: '板卡类型简称，如 MIC' },
      modelId: { type: 'string' }
    }
  },
  description: '板卡类型到模型 id 的映射；可省略，默认使用项目配置或 BanKa_MIC/SDI/SDOV'
}

export function createGenerateTools(): WebMCP.ModelContextTool[] {
  return [
    {
      name: 'scene.generate_equipment_room',
      title: '生成信号设备室',
      description:
        '按机柜名称、类型、板卡配置批量生成信号设备室。机柜按行列排布，板卡挂在机柜下。单次最多 50 个机柜。会先弹确认。',
      inputSchema: {
        type: 'object',
        required: ['rows'],
        properties: {
          rows: {
            type: 'array',
            minItems: 1,
            maxItems: 50,
            items: {
              type: 'object',
              required: ['name', 'boards'],
              properties: {
                name: { type: 'string', maxLength: 80 },
                type: { type: 'string', maxLength: 40, description: '机柜类型，如 ATS / DCS' },
                boards: { type: 'string', maxLength: 200, description: '板卡配置，如 MIC×2,SDI×1' }
              }
            }
          },
          cabinetModelId: { type: 'string', description: '机柜模型 id；默认 ATS_GuiTi' },
          boardTypes: boardSchema,
          capacityPerRow: { type: 'integer', minimum: 1, maximum: 12, description: '每行机柜数，默认 5' },
          stepX: { type: 'number', minimum: 0.1, maximum: 20, description: '列间距，米' },
          stepZ: { type: 'number', minimum: 0.1, maximum: 20, description: '行间距，米' },
          firstPosition: {
            type: 'array',
            items: { type: 'number' },
            minItems: 3,
            maxItems: 3,
            description: '第一个机柜位置，默认 [0,0,0]'
          }
        }
      },
      annotations: { readOnlyHint: false, consequentialHint: true, untrustedContentHint: false },
      execute: async (input) => {
        const ms = useModelStore()
        const rows = Array.isArray(input.rows) ? (input.rows as CabinetRow[]) : []
        if (!rows.length) return fail('INVALID_INPUT', 'rows 不能为空')
        if (rows.length > 50) return fail('LIMIT_EXCEEDED', '单次最多生成 50 个机柜')
        const project = useProjectStore()
        const cabinetModel =
          ms.getModel(String(input.cabinetModelId || '')) ||
          ms.models.find((m) => m.name === 'ATS_GuiTi') ||
          ms.models.find((m) => /GuiTi|机柜|Cabinet/i.test(m.name))
        if (!cabinetModel) return fail('MODEL_NOT_FOUND', '未找到机柜模型，请先通过 model.search 查询机柜模型')

        let boardTypes: { typeName: string; modelId: string }[] = []
        if (Array.isArray(input.boardTypes) && input.boardTypes.length) {
          boardTypes = input.boardTypes
            .map((b: any) => ({ typeName: String(b.typeName || ''), modelId: String(b.modelId || '') }))
            .filter((b) => b.typeName && b.modelId)
        } else {
          boardTypes = (project.config.generate.cabinet.boardTypes || []).map((b) => ({ ...b }))
        }
        if (!boardTypes.length) {
          const defaults = ['MIC', 'SDI', 'SDOV']
          boardTypes = defaults
            .map((typeName) => {
              const model = ms.models.find((m) => m.name === `BanKa_${typeName}` || m.name.endsWith(`_${typeName}`))
              return model ? { typeName, modelId: model.id } : null
            })
            .filter(Boolean) as { typeName: string; modelId: string }[]
        }
        if (!boardTypes.length) {
          return fail('BOARD_MODEL_MISSING', '没有可用板卡模型，请先提供 boardTypes')
        }

        const capacity = Math.min(12, Math.max(1, Number(input.capacityPerRow) || project.config.generate.cabinet.cabinetCapacityPerRow || 5))
        const stepX = Math.min(20, Math.max(0.1, Number(input.stepX) || project.config.generate.cabinet.cabinetStep?.x || 0.8))
        const stepZ = Math.min(20, Math.max(0.1, Number(input.stepZ) || project.config.generate.cabinet.cabinetStep?.z || 2))
        const first = Array.isArray(input.firstPosition) ? input.firstPosition.slice(0, 3).map(Number) : [0, 0, 0]
        if (first.length < 3 || first.some((n) => !Number.isFinite(n) || Math.abs(n) > 10000)) {
          return fail('INVALID_INPUT', 'firstPosition 必须是有限的 [x,y,z]')
        }

        const result = buildCabinetScene({
          rows,
          cabinetModelId: cabinetModel.id,
          boardTypes,
          cfg: {
            boardTypes,
            cabinetStep: { x: stepX, z: stepZ },
            firstCabinetPos: { x: first[0], y: first[1], z: first[2] },
            cabinetCapacityPerRow: capacity,
            boardWidth: 0.0245,
            boardNamePrefix: 'BanKa_'
          }
        })
        project.touchProject()
        const manager = getSceneManager()
        await manager?.awaitReady()
        manager?.frameAll()
        return ok({
          cabinets: result.cabinets,
          boards: result.boards,
          cabinetModel: cabinetModel.name,
          boardTypes,
          capacityPerRow: capacity
        })
      }
    },
    {
      name: 'scene.generate_station',
      title: '生成全景车站',
      description:
        '从结构化配置生成全景车站（主模型 + 设备列表）。会先弹确认。设备数量上限 200。配置结构可先参考模板 docs/templates/station-template.json。',
      inputSchema: {
        type: 'object',
        required: ['config'],
        properties: {
          config: {
            type: 'object',
            description: 'StationConfig：{ name?, station: {modelId/modelName, position?, rotation?}, devices?: DeviceSpec[] }'
          }
        }
      },
      annotations: { readOnlyHint: false, consequentialHint: true, untrustedContentHint: false },
      execute: async (input) => {
        const config = input.config as StationConfig
        if (!config || typeof config !== 'object' || !config.station) {
          return fail('INVALID_INPUT', '缺少 station 字段')
        }
        if (JSON.stringify(config).length > 200_000) return fail('LIMIT_EXCEEDED', '配置过大，请精简到 200KB 以内')
        if ((config.devices || []).length > 200) return fail('LIMIT_EXCEEDED', '单次最多生成 200 个设备')
        const result = buildStationScene(config)
        useProjectStore().touchProject()
        const manager = getSceneManager()
        await manager?.awaitReady()
        manager?.frameAll()
        return ok({ main: result.main, devices: result.devices })
      }
    },
    {
      name: 'scene.generate_track',
      title: '生成轨道 / 隧道',
      description:
        '从结构化配置拼接轨段、可拉伸模型、车站与设备。会先弹确认。轨段上限 50，设备上限 200。',
      inputSchema: {
        type: 'object',
        required: ['config'],
        properties: {
          config: {
            type: 'object',
            description: 'TrackConfig：{ name?, start?, axis?, segments?, stretchables?, station?, devices? }'
          }
        }
      },
      annotations: { readOnlyHint: false, consequentialHint: true, untrustedContentHint: false },
      execute: async (input) => {
        const config = input.config as TrackConfig
        if (!config || typeof config !== 'object') return fail('INVALID_INPUT', 'config 不能为空')
        if (JSON.stringify(config).length > 200_000) return fail('LIMIT_EXCEEDED', '配置过大，请精简到 200KB 以内')
        if ((config.segments || []).length > 50) return fail('LIMIT_EXCEEDED', '单次最多 50 段轨段')
        if ((config.stretchables || []).length > 30) return fail('LIMIT_EXCEEDED', '单次最多 30 个可拉伸模型')
        if ((config.devices || []).length > 200) return fail('LIMIT_EXCEEDED', '单次最多 200 个设备')
        const result = buildTrackScene(config)
        useProjectStore().touchProject()
        const manager = getSceneManager()
        await manager?.awaitReady()
        manager?.frameAll()
        return ok({ segments: result.segments, devices: result.devices })
      }
    }
  ]
}

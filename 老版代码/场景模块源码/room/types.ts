import { Object3D, Vector3 } from 'three';

export type StateAspect = {
  aspectName: string;
  affectingProperties: AffectingProperty[];
  stateValues: StateValue[];
  textStateSetting?: TextStateSetting;
};
export type TextStateSetting = {
  pivotPosition: [number, number, number];
  fontSize: number;
  fontColor: [number, number, number];
  fontWeight: FontWeight;
};
export type FontWeight = 'REGULAR' | 'BOLD';
export type AffectingProperty =
  | 'COLOR'
  | 'POSITION'
  | 'ROTATION'
  | 'TEXT'
  | 'VISIBLE';
export type StateValue = { name: string; partSettings: PartSetting[] };
export type PartSetting = {
  targetPartName: string;
  color: number[];
  position: number[];
  rotation: number[];
  visible: boolean;
};
export type ModelInfo = {
  modelId: string; //
  name: string; //
  code: string;
  position: [number, number, number];
  rotation: [number, number, number, string];
  scale: [number, number, number];
  visible: boolean;
  children: ModelInfo[];
  defaultStateSettings: [];
  modelName?: string;
  modelPath?: string;
  needBox?: boolean;
  hasStateAspects?: boolean;
  parentModel?: number;
  id?: number
  loaderComplete?: boolean;
};
export type SceneJson = {
  version: number;
  name: string;
  models: ModelInfo[];
};

export type AlarmItem = {
  monitorEqupCode: string,
  alarmLevelName: string,
  alarmOccurTime: string,
  alarmInfo: string,
  alarmCount: string,
  alarmResetTime: string
};

export type ModelUserData = {
  type: '板卡' | '机柜';
  name: string; //板卡名称
  code: string; // 模型唯一标识
  isModel: boolean; // 是否是模型的根节点
  parentCode: string; // 模型父节点的code
};

export type ModelData = {
  modelName: string;
  code: string;

  position: [number, number, number];
  rotation: [number, number, number, string];
  center: Vector3;
  model: THREE.Object3D;
  children: CardMap;
};

export type CardMap = {
  [boardId: number]: {
    code: string;
    position: [number, number, number];
    rotation: [number, number, number, string];
  };
};

export type ParentNode = {
  modelName: string;
  code: string;
  position: [number, number, number];
  rotation: [number, number, number, string];
  center: Vector3;
};

export type CardIdMap = {
  [threeId: string]: {
    code: string;
    object: THREE.Object3D;
  };
};

export type CardCodeMap = {
  [code: string]: {
    code: string;
    object: THREE.Object3D;
    belongedCabinetObject: THREE.Object3D;
    belongedCabinetThreeId: string;
  };
};

export type CabinetIdMap = {
  [threeId: string]: {
    code: string;
    object: THREE.Object3D;
    boardThreeIds: string[];
  };
};

export type BoardCardMap = {
  [cardCode: string]: {
    model: Object3D;
    cabinetName: string;
    lightMap: {};
  };
};

export type AlarmCardItem = {
  id: string;
  statusValue: string;
  isError: boolean;
  itemValue: string;
  itemName:string
};
export type ModelList = {
  id: string;
  name: string;
};

export type Model = {
  modelId: string;
  [key: string]: any; // 其他属性（如有）
}

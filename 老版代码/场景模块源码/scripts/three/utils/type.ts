import { Vector3, Object3D } from 'three';
export type StateAspect = {
  aspectName: string;
  dataPropName: string;
  affectingProperties: AffectingProperty[];
  stateValues: StateValue[];
  textStateSetting?: TextStateSetting;
};

export type TextStateSetting = {
  pivotPosition: [number, number, number]; // 轴心位置
  fontSize: number; // 字号
  fontColor: [number, number, number]; // 字色
  fontWeight: FontWeight; // 字重
  defaultContent?: string; // 默认文字内容
  textAlign?: 'left' | 'center' | 'right'; // 水平对齐
  verticalAlign?: 'top' | 'center' | 'bottom'; // 垂直对齐
  areaSize?: [number, number]; // 区域大小
  padding?: [number, number]; // 内边距设置
  backgroundUrl: string; // 背景图片URL
};

export type FontWeight = 'REGULAR' | 'BOLD';

export type PartSetting = {
  targetPartName: string;
  color: [number, number, number];
  position: [number, number, number];
  rotation: [number, number, number];
  visible: boolean;
};

// 包围盒
export type BoundingBox = {
  position: [number, number, number]; // 中心位置
  size: [number, number, number]; // 大小
};

export type AffectingProperty =
  | 'COLOR'
  | 'POSITION'
  | 'ROTATION'
  | 'VISIBLE'
  | 'TEXT';

export type StateValue = {
  name: string;
  dataPropValue: string;
  partSettings: PartSetting[];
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
};

export type AlarmItem = {
  monitorEqupCode: string,
  alarmLevelName: string,
  alarmOccurTime: string,
  alarmInfo: string,
  alarmCount: string,
  alarmResetTime: string
};

export type SceneJson = {
  version: number;
  boundingBox: {
    center: [number, number, number];
    size: [number, number, number];
  };
  name: string;
  models: ModelInfo[];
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

export type BoardCardMap = {
  [cardCode: string]: {
    model: Object3D;
    cabinetName: string;
  };
};

export type ModelUserData = {
  type: '板卡' | '机柜';
  code: string; // 模型唯一标识
  isModel: boolean; // 是否是模型的根节点
  parentCode: string; // 模型父节点的Code
};


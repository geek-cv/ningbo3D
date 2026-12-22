export type StateAspect = {
  aspectName: string;
  affectingProperties: AffectingProperty[];
  stateValues: StateValue[];
};
export type AffectingProperty = 'COLOR' | 'POSITION' | 'ROTATION';
export type StateValue = { name: string; partSettings: PartSetting[] };
export type PartSetting = {
  targetPartName: string;
  color: number[];
  position: number[];
  rotation: number[];
};
export type ModelInfo = {
  modelId: string;
  name: string;
  code: string;
  position: [number, number, number];
  rotation: [number, number, number, string];
  scale: [number, number, number];
  visible: boolean;
  children: ModelInfo[];
};
export type SceneJson = {
  version: number;
  name: string;
  models: ModelInfo[];
};
export type ChildPanel = {
  active: boolean;
  name: string;
  position: [number, number, number];
  target: [number, number, number];
};
export type ModelUserData = {
  type: '板卡' | '机柜';
  name: string; //板卡名称
  code: string; // 模型唯一标识
  isModel: boolean; // 是否是模型的根节点
  parentCode: string; // 模型父节点的Code
};



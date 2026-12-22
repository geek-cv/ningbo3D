export type AlarmItem = {
  grade: string;
  boardCard: string;
  equipment: string;
  data: string;
  time: string;
};

export type StationCenter = {
  center: [number, number, number];
  name: string;
  modelGroup: THREE.Object3D;
};

export type ChildPanel = {
  active: boolean;
  name: string;
  position: [number, number, number];
  target: [number, number, number];
};

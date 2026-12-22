// 列车定位：根据定位数据定位列车位置
import * as THREE from "three";
import gsap from "gsap";

// 定位区段
type PosSegment = {
  code: string;
  start: [number, number, number];
  end: [number, number, number];
  actualLength: number;
  isBesideStation?: boolean;
  stationOffset?: number;
};

// 设置 ---------------------------------------------------------------------------------

// 列车模型名称
const targetTrainModelName = "Train_LieChe";
// 列车模型物体
let trainModel: THREE.Object3D | null = null;
// 测试数据 -----------------------------------------------------------------------------

let testInputs: any = [];



const _start = new THREE.Vector3();
const _end = new THREE.Vector3();
const _vec = new THREE.Vector3();
const _pos = new THREE.Vector3();

function nextPosition(segmentCodeMap: PosSegment) {
  const currentPosData = testInputs[0];
  const list = [
    { name: 'T1106', z: 22.5 },
    { name: 'T1202', z: 22.5 },
    { name: 'T1210', z: 7.5 },
    { name: 'T1212', z: 7.5 },
    { name: 'T1214', z: 7.5 },
    { name: 'T1216', z: 7.5 },
    { name: 'T1207', z: -7.5 },
    { name: 'T1209', z: -7.5 },
    { name: 'T1211', z: -7.5 },
    { name: 'T1213', z: -7.5 },
    { name: 'T1105', z: -22.5 },
    { name: 'T1107', z: -22.5 },
    { name: 'T1201', z: -22.5 },
    { name: 'T1506', z: 15 },
    { name: 'T1510', z: 0 },
    { name: 'T2106', z: 15 },
    { name: 'T2108', z: 0 },
    { name: 'T2110', z: 0 },
    { name: 'T2112', z: 0 },
    { name: 'T2806', z: 22.5 },
    { name: 'T2808', z: 7.5 },
    { name: 'T2810', z: 7.5 },
    { name: 'T2812', z: 7.5 },
    { name: 'T2814', z: 7.5 },
    { name: 'T2817', z: -7.5 },
    { name: 'T2815', z: -7.5 },
    { name: 'T2813', z: -7.5 },
    { name: 'T2811', z: -7.5 },
    { name: 'T2807', z: -22.5 },
    { name: 'T2809', z: -22.5 }]
  const currentSegmentData = segmentCodeMap[currentPosData.segmentCode];

  if (!currentSegmentData) {
    return
  } else {
    _start.fromArray(currentSegmentData.start);

    _end.fromArray(currentSegmentData.end);
    _vec.copy(_end).sub(_start).setLength(Number(currentPosData.offset));

    if (currentPosData.offset == "0") {
      // 当偏移为0时，定位到当前区段的中间点
      const positionX = (_start.x + _end.x) / 2
      list.map((item) => {
        if (item.name === currentPosData.segmentCode) {
          _pos.set(positionX, _start.y, item.z)
        } else {
          _pos.set(positionX, _start.y, _start.z)
        }
      })
    } else {
      _pos.copy(_start).add(_vec);
    }

    // 计算是否有偏移角度（是否在道岔上面）
    const rotY = -Math.atan2(_end.z - _start.z, _end.x - _start.x);

    trainModel.visible = true
    trainModel.position.copy(_pos);
    trainModel.rotation.y = rotY;
  }
}

// API ----------------------------------------------------------------------------------


// 开始模拟定位
export function startSimPositioning(
  group: THREE.Object3D,
  position: {},
  segmentData: PosSegment
) {
  trainModel = group;
  testInputs = [position];
  if (trainModel == null) {
    console.warn(`未找到列车模型“${targetTrainModelName}”`);
    return
  }
  if (testInputs.length == 0) return;

  nextPosition(segmentData);
}




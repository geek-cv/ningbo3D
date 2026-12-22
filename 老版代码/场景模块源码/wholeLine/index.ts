import * as THREE from "three";
import { config } from "./config";

// 计算鼠标点击位置的二维向量
function calculateMousePosition(event: MouseEvent, container: HTMLElement) {
  return new THREE.Vector2(
    (event.offsetX / container.clientWidth) * 2 - 1,
    -(event.offsetY / container.clientHeight) * 2 + 1
  );
}

// 创建射线投射器
function createRaycaster(
  mousePosition: THREE.Vector2,
  camera: THREE.PerspectiveCamera
) {
  let raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(mousePosition, camera);
  return raycaster;
}

// 获取射线与模型的交点
function getIntersectedObject(
  raycaster: THREE.Raycaster,
  textBoard: THREE.Group | THREE.Scene
) {
  let intersects = raycaster.intersectObject(textBoard, true);
  return intersects.length ? intersects[0].object : null;
}

export { calculateMousePosition, createRaycaster, getIntersectedObject };

// 处理车辆定位逻辑-------------------------------------------------------------------

// 解析列车的位置信息
export function extractTrainPosition(arr: any[]): {
  [pointCode: string]: string;
} {
  return arr.reduce((result, item) => {
    result[item.pointCode] = item.jumpValue;
    return result;
  }, {});
}

// 排序列车列表
export function sortTrainList(a: any, b: any) {
  const numA = parseInt(a.label.match(/\d+/)[0], 10);
  const numB = parseInt(b.label.match(/\d+/)[0], 10);
  return numA - numB;
}

export function highLightTheModel(object: THREE.Mesh, status: string): void {
  const material = object.material as THREE.Material;

  if (status && status == "true") {
    // 高亮：设置为红色半透明
    material.opacity = 0.45; // 半透明
  } else {
    // 取消高亮：设置为完全透明
    material.opacity = 0; // 完全透明
  }
}

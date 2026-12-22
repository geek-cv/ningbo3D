import {
  Component,
  ElementRef,
  AfterViewInit,
  ViewChild,
  Renderer2,
  HostListener,
  OnDestroy,
  OnInit,
  ChangeDetectorRef,
  ChangeDetectionStrategy,
} from "@angular/core";

import { Location } from "@angular/common";
import { Router, ActivatedRoute } from "@angular/router";
import { Observable } from "rxjs";
import gsap from "gsap";
import { cloneDeep, forEach, keyBy } from "lodash-es";

import App from "../scripts/three/App";
import TourControls from "../scripts/three/TourControls";
import DynamicTextSprite from "../scripts/three/DynamicTextSprite";
import { boundingCalculator } from "../scripts/three/utils/BoundingCalculator";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import * as THREE from "three";

import { NzMessageService } from "ng-zorro-antd/message";
import { MonitoringSidebarLeftComponent } from "../component/sidebar-left/sidebar-left.component";
import { MonitoringSidebarRightComponent } from "../component/sidebar-right/sidebar-right.component";

import {
  loadModel2,
  createSurroundWireFrame,
  worldToScreen,
  flyToCurrentPoint,
  flyToCurrentCard,
  readDeviceStatus,
  popUpAnimation,
  findModelRootNode,
  findModelParentNode,
  findMeshWithUserDataName,
  highLightTheModel,
  restoreOriginalColors,
  idToName,
  cloneObject,
  addSceneLight,
  modifyBoundingBoxColor,
  applyQuaternionRotation,
  findMeshByLightName,
  positionTransition,
  positiveCulling,
  modelFlicker,
  judgeModelType,
  applyNormalDefaultStateSetting,
  modifyCacheState,
  isCache,
} from "../scripts/three/utils/index";

import {
  SceneJson,
  AlarmItem,
  ModelUserData,
  ModelData,
  CardMap,
  AlarmCardItem,
  BoardCardMap,
  Model,
} from "./types";
import { StateAspect, ModelInfo } from "../scripts/three/utils/type";

import { MonitoringService } from "../../services/monitoring.service";

import { CrrcWebsocketService } from "@shared/services/http-services/crrc-websocket.service";
import { CrrcUser } from "@shared/models/crrc-user";

import { config, boardStatusMapping } from "./config";
import { isNgTemplate } from "@angular/compiler";

const box3 = new THREE.Box3();
const geometry = new THREE.BoxGeometry();

@Component({
  selector: "monitoring-sceneroom",
  templateUrl: "./scene-room.component.html",
  styleUrls: ["./scene-room.component.less"],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MonitoringSceneRoomComponent
  implements AfterViewInit, OnDestroy, OnInit {
  // 请求数据参数
  lineCode: string = "";
  topicCode: string = "";
  themeId: string = "";
  lineId: string = "";
  sectionId: string = "";
  sectionCode: string = "";
  stationCode: string = "";
  topic: any = {};

  allLineSectionData: {
    stationName: string;
    sectionId: string;
    stationCode: string;
  }[] = [];

  timer: any = -1;
  timer1: any = -1;
  timer2: any = -1;
  lastRaf: any = -1; // 上一个渲染动画的句柄

  app!: App;

  scene2 = new THREE.Scene();
  scene3 = new THREE.Scene();
  container!: HTMLElement;

  // 识别模型
  raycaster = new THREE.Raycaster(); // 光线投掷器

  loadFailureModelMap: { [modelId: string]: string } = {}; // 加载失败模型映射

  displayModelCode = ""; // 模型名称弹窗
  isNameShown = false; // 模型名称弹窗显隐
  sceneLoaded = false;

  isSwitch = false;
  isLightShow: boolean = false;
  isFirstPerson: boolean = false; // 是否是第一人称显示
  isTipShow: boolean = false; // 提示弹窗是否开启
  isCardShow: boolean = false; // 板卡弹窗
  percent = 0;
  cabinetName: string = ""; // 当前打开门机柜名称
  currentCabinetAlarmCards: {
    id: string;
    statusValue: string;
    isError: boolean;
    itemName: string
  }[] = [];

  // 模型信息
  currentModel: THREE.Object3D | undefined; // 当前选中模型
  modelGroup: THREE.Group = new THREE.Group();
  wireFrameGroup: THREE.Group = new THREE.Group();
  textBoard: THREE.Group = new THREE.Group();
  alarmGroup: THREE.Group = new THREE.Group();

  positions = new THREE.Vector2(); // 世界坐标转屏幕坐标
  mouse = new THREE.Vector2();
  mousePosition = new THREE.Vector2();
  currentSelModelPosition = new THREE.Vector3(); // 当前选中模型位置

  boardBoundingBoxMesh: THREE.Object3D | undefined; // 板卡线框包围盒
  currentSceneNumber: 1 | 2 | 3 = 1; // 当前scene层级

  boardCardBox: {
    [name: string]: {
      model: THREE.Mesh;
    };
  } = {}; // 报警板卡

  initialCardPosition: {
    [groupId: string]: THREE.Vector3;
  } = {}; // 每个板卡初始位置

  globalDataStructure = {
    cabinets: [] as ModelData[],
    boardCardMap: {} as BoardCardMap,
  }; // 全局数据结构

  cabinets: any[] = [];

  deviceStatus: {
    name: string;
    deviceName: string;
    stateAspects: StateAspect[];
    modelInfo: ModelInfo
  }[] = []; // 模型状态数据

  alarmCard: {
    [key: string]: AlarmCardItem;
  } = {}; //板卡告警数据

  statefulCabinetCode: {
    cabinetName: string;
    position: [number, number, number];
    cabinetSize: [number, number, number];
  }[] = []; //有状态机柜名称

  // 当前点击的告警列表项信息
  cardAlarmItems: any = {};

  // 设备点位温湿度
  environmentalMonitor: {
    name: string;
    wd: string;
    sd: string;
  }[] = [];

  modelNameJson: { id: string; name: string }[] = []; // id名称对照

  layerOneHiddenModel: THREE.Object3D | undefined; // 第一层被隐藏模型
  layerTwoHiddenModel: THREE.Object3D | undefined; // 第二层被隐藏模型
  layerOneCloneGroup: THREE.Object3D | undefined; // 第一层被复制模型
  layerTwoCloneGroup: THREE.Object3D | undefined; // 第二层被复制模型

  mask1: THREE.Mesh | undefined; //一层级遮罩蒙版
  mask2: THREE.Mesh | undefined; //二层级遮罩蒙版

  firstPerson!: TourControls; // 第一人称视角
  threePerson!: OrbitControls; // 第三人称视角
  controls!: OrbitControls | TourControls;

  // 创建一个事件队列来存储子节点加载的任务
  childLoadingQueue: Array<() => Promise<void>> = [];

  // websocket
  private crrcWebsocketService: CrrcWebsocketService;
  private socketClient: any;

  private user: CrrcUser;
  @ViewChild("card") cardModalRef?: ElementRef;
  @ViewChild("modelName") modelNameRef?: ElementRef;
  @ViewChild(MonitoringSidebarLeftComponent)
  sidebarLeftComponent: MonitoringSidebarLeftComponent;
  @ViewChild(MonitoringSidebarRightComponent)
  sidebarRightComponent: MonitoringSidebarRightComponent;

  constructor(
    private renderer: Renderer2,
    private location: Location,
    private route: ActivatedRoute,
    public router: Router,
    private message: NzMessageService,
    private changeDetectorRef: ChangeDetectorRef,
    private service: MonitoringService
  ) {
    this.user = CrrcUser.shareInstance(CrrcUser);
    this.crrcWebsocketService = new CrrcWebsocketService();
    this.lineId = this.user.lineId;
    this.lineCode = this.user.currentLine;

    // 读取路由参数
    this.route.queryParams.subscribe((params) => {
      try {
        this.sectionCode = params["sectionCode"];
      } catch (error) {
        console.error("加载失败：" + (error as Error).message);
      }
    });
  }

  // 组件数据
  switchValue = false;
  switchLight = false;
  optionList: any[] = [];

  selectedValue: { label: string; value: string; sectionCode: string } = {
    label: "",
    value: "",
    sectionCode: "",
  };

  oldSelectedValue: any = {};

  // 切换场景
  switchScene(value: any) {
    this.isSwitch = true
    if (value == this.oldSelectedValue.value) return;
    this.sectionCode = value;

    // 关闭上一个websocket连接
    if (this.socketClient) {
      this.socketClient.unsubscribe();
      this.socketClient = undefined;
    }
    if (this.crrcWebsocketService) {
      this.crrcWebsocketService.closeWebsocket();
    }

    this.crrcWebsocketService.closeMessage.subscribe(() => {
      console.log("=====websoket 关闭后回调========");
    });
    // 清空板卡状态组
    this.boardCardBox = {};
    // 清空设备房点位信息
    this.environmentalMonitor = [];
    // 清空当前设备房的板卡告警数据
    this.alarmCard = {};
    this.abnormalCabinetNames = [];
    this.currentCabinetAlarmCards = [];
    // 清空设备状态
    this.deviceStatus = []

    // 清空机柜文本列表
    this.cabinetTextList = [];
    const isJump = this.getRoomSceneJson();

    if (isJump) {
      this.updateNavigationExtras(this.sectionCode);

      this.app.renderer.domElement.removeEventListener(
        "pointermove",
        this.onPointerMoveBind
      );

      this.globalDataStructure.cabinets = [];
      this.globalDataStructure.boardCardMap = {};
      this.cabinets = [];
      this.alarmGroup.clear();
      this.modelGroup.clear();
      this.textBoard.clear();

      this.statefulCabinetCode = [];
      this.requestSceneData(this.topic.svgFileUrl);
    } else {
      this.selectedValue = cloneDeep(this.oldSelectedValue);
    }
  }

  updateNavigationExtras(sectionCode: string) {
    // 将sectionCode放到路由参数中，用来判断当前站。
    this.router.navigate(["/monitoring/scene/room"], {
      queryParams: { sectionCode: sectionCode },
      replaceUrl: true,
    });
  }

  // 加载场景逻辑---------------------------------------------------------------
  // 获取场景数据
  async requestSceneData(url: string) {
    try {
      const sceneData = await this.fetchSceneData(url);
      await this.fetchModelNameJson();

      for await (const model of sceneData?.models) {
        const { device, modelName } = await this.handleModelName(model);

        const nodeLevel1 = await this.loadModel(
          model,
          modelName,
          this.modelGroup
        );

        const center = this.getModelCenter(nodeLevel1);

        const modelData = {
          modelName: model.name,
          code: model.code,
          position: model.position,
          rotation: model.rotation,
          center: center,
          model: nodeLevel1,
          children: [],
        };

        if (device) this.handleCabinetData(device, model, nodeLevel1);

        this.handleModelNode(model, modelName, modelData, nodeLevel1);

        // 加载模型子节点
        if (model.children.length > 0) {
          this.childLoadingQueue.push(async () => {
            await this.loadModelChildren(
              model.children,
              nodeLevel1,
              model.name,
              modelData
            );
          });
        }
      }


      // 等待所有父级加载完成后，再执行子节点加载
      for (const loadChildrenTask of this.childLoadingQueue) {
        loadChildrenTask();
      }
      this.childLoadingQueue = [];
      // 将设置状态的柜门全部关闭
      this.statefulCabinetCode.forEach((item, index) => {
        this.closeTheDoor(item.cabinetName, this.modelGroup);
      });

      // 为每个机柜创建告警包围盒
      this.cabinetAlarmMark();

      // 创建机柜字体
      this.createCabinetText();


      this.requestCardStatusDataAll();
      this.initStompService();
      setTimeout(() => {
        this.requestCardStatusDataAll();
      }, 8000);


      this.app.renderer.domElement.addEventListener(
        "pointermove",
        this.onPointerMoveBind
      );

      this.cabinets = this.globalDataStructure.cabinets.map((cabinet) => {
        return {
          deviceName: cabinet.modelName,
          status: config.normal,
        };
      });

      // 右侧机柜列表排序
      this.cabinets.sort((a, b) => {
        return a.deviceName
          .toLowerCase()
          .localeCompare(b.deviceName.toLowerCase());
      });

      this.changeDetectorRef.markForCheck();
      this.changeDetectorRef.detectChanges();

      // 轮询更新机柜状态
      this.timer2 = setInterval(() => {
        this.filterAbnormalCabinetNames();
      }, 1000);
    } catch (error) {
      console.log(error);
    }
  }

  async handleModelName(
    model: Model
  ): Promise<{ device: any; modelName: string }> {
    try {
      // 判断 model.modelId 是否是 GROUP 类型，决定获取模型名称
      const modelName =
        model.modelId === config.GROUP
          ? model.modelId
          : idToName(model.modelId, this.modelNameJson);

      // 如果 modelName 是 GROUP，则不再执行设备读取操作
      if (modelName === config.GROUP) {
        return { device: null, modelName };
      }

      // 异步读取设备状态
      const device = await readDeviceStatus(modelName);

      return { device, modelName };
    } catch (error) {
      // 错误处理：可以选择返回默认值，或抛出错误
      console.error("Error in handleModelName:", error);
      return { device: null, modelName: "" };
    }
  }

  handleCabinetData(device: any, modelInfo: ModelInfo, model: THREE.Object3D) {
    // 存储模型状态
    this.deviceStatus.push({ ...device, deviceName: modelInfo.name, modelInfo });

    // 如果当前模型有状态，加载完成后先应用一次状态。
    if (device)
      console.log('mmmm',modelInfo.defaultStateSettings);
      
    applyNormalDefaultStateSetting(
      model,
      device?.stateAspects,
      modelInfo.defaultStateSettings
    );

    // 获取当前机柜尺寸
    const cabinetSize = this.calcModelSizeAndPosition(model);
    if (modelInfo.name.includes(config.cabinet)) {
      const newCabinet = {
        cabinetName: modelInfo.name,
        position: modelInfo.position,
        cabinetSize: cabinetSize,
      };
      // 将数据添加到数组中
      this.statefulCabinetCode.push(newCabinet);
    }
  }

  getModelCenter(model: THREE.Object3D) {
    // 将模型数据添加到全局数据结构中
    box3.setFromObject(model);
    const distance = new THREE.Vector3();
    box3.getCenter(distance);
    const center = distance.sub(model.position);
    return center;
  }

  async fetchSceneData(url: string) {
    const resp = await fetch(url);
    if (resp.status !== 200) {
      this.message.warning("未找到场景数据");
    }
    return resp.json();
  }

  async fetchModelNameJson() {
    // 获取id对应表
    const _list = await fetch("/3d/models/_list.json");
    this.modelNameJson = await _list.json();
  }

  async loadModel(
    model: ModelInfo,
    modelName: string,
    parentNode: THREE.Object3D,
    parentName?: string
  ) {
    if (model.visible == undefined) model.visible = true;

    const nodeLevel1 = await loadModel2(
      modelName,
      model.name,
      model.code,
      parentNode,
      model.position,
      model.rotation,
      model.scale,
      model.visible,
      parentName
    );

    return nodeLevel1;
  }

  async loadModelChildren(
    children: ModelInfo[],
    parentNode: THREE.Object3D,
    parentName: string,
    parentModelData?: ModelData
  ) {
    for await (const childModel of children) {
      if (childModel.visible == undefined) childModel.visible = true;

      const { device, modelName } = await this.handleModelName(childModel);

      // 因为网口与板卡不同，板卡父级是机柜，网口的父级是交换机，所以需要做处理。
      if (childModel.code && childModel.name.includes("WangKou")) {
        const object3D = findModelParentNode(parentNode);
        if (object3D) {
          parentName = object3D.userData["name"];
        }
      }

      // 得到当前加载出来的模型
      const childrenModel = await this.loadModel(
        childModel,
        modelName,
        parentNode,
        parentName
      );

      // 如果当前模型有状态，加载完成后先应用一次状态。
      if (device)
      applyNormalDefaultStateSetting(
        childrenModel,
        device?.stateAspects,
        childModel.defaultStateSettings
      );

      if (childModel.code) this.createDeviceBox(childModel, childrenModel);

      if (parentModelData) {
        const index =
          this.globalDataStructure.cabinets.indexOf(parentModelData);
        this.globalDataStructure.cabinets[index].children[childrenModel.id] = {
          code: childModel.code,
          position: childModel.position,
          rotation: childModel.rotation,
        };
      }

      // 记录板卡初始位置
      if (this.initialCardPosition[childrenModel.id] == null) {
        this.initialCardPosition[childrenModel.id] =
          childrenModel.position.clone();
      }

      const userData = childrenModel.userData as ModelUserData;

      if (userData.code) {
        // 获取灯珠数据结构。
        const lightMap = this.addLampDisplayDataStructure(childrenModel);

        this.globalDataStructure.boardCardMap[userData.code] = {
          model: childrenModel,
          cabinetName: userData.parentCode,
          lightMap: lightMap,
        };
      }

      if (childModel.children.length > 0) {
        await this.loadModelChildren(
          childModel.children,
          childrenModel,
          modelName
        );
      }
    }
  }

  // 处理模型节点，处理数据
  async handleModelNode(
    model: any,
    modelName: string,
    modelData: any,
    nodeLevel1: THREE.Object3D
  ) {
    // 模型类型
    if (model.name.includes(config.cabinet)) {
      this.globalDataStructure.cabinets.push(modelData);
    }
    if (this.initialCardPosition[nodeLevel1.id] == null) {
      this.initialCardPosition[nodeLevel1.id] = nodeLevel1.position.clone();
    }

    if (model.name.includes(config.modelName.roomName)) {
      positiveCulling(nodeLevel1);
      // 下面这一行似乎没有作用。
      nodeLevel1.layers.enable(2);
    }

    if (model.name.includes(config.modelName.roofName)) {
      this.roof = nodeLevel1;
      // 设置为2000是不想让Raycaster光线检测器检测到
      this.roof.position.y = 2000;
    }
  }

  calcModelSizeAndPosition(model: THREE.Object3D) {
    box3.setFromObject(model);
    // 获取模型的最大最小点
    const minPoint = box3.min;
    const maxPoint = box3.max;

    // 计算长、宽、高
    const width = (maxPoint.x - minPoint.x) / 2;
    const height = maxPoint.y - minPoint.y + model.position.y;
    const depth = maxPoint.z - minPoint.z + model.position.z;
    let size: [number, number, number];
    return (size = [width, height, depth]);
  }

  // 创建提示消息
  createTipsMessage(type: string, message: string): void {
    this.message.create(type, `${message}`);
  }

  // 组件事件传递---------------------------------------------------------------
  // 设备列表点击事件
  async OnDeviceNameChange(cabinetName1: string) {
    if (this.currentSceneNumber != 1) {
      return;
    }
    if (this.cabinetName) {
      this.closeTheDoor(this.cabinetName, this.modelGroup);
      this.cabinetName = "";
    }
    // 收回板卡
    this.takeBackCard();
    this.modelGroup.traverse((node) => {
      const userData = node.userData as ModelUserData;
      if (userData.name == "机柜_" + cabinetName1) {
        this.currentSelModelPosition.copy(node.position);
        flyToCurrentPoint(this.app.orbitControls, node.position, node.rotation);

        this.currentSelModelPosition.copy(node.position);
        this.boardBoundingBoxMesh = createSurroundWireFrame(
          node,
          this.wireFrameGroup
        );
      }
    });
  }

  // 设备状态列表点击事件
  OnDeviceStatusListChange(item: string) {
    if (!this.layerOneCloneGroup) return; // 避免对空对象执行操作
    // 获取相机当前的位置和朝向
    const camera = this.app.orbitControls.object;
    const cameraPosition = camera.position.clone();
    const cameraDirection = new THREE.Vector3(0, 0, -1).applyQuaternion(
      camera.quaternion
    );

    // 计算目标位置
    const targetPosition = cameraPosition.add(
      cameraDirection.multiplyScalar(1.5)
    );

    // 查找符合条件的 Mesh
    const foundMesh = findMeshWithUserDataName(
      this.layerOneCloneGroup,
      THREE.Group
    );

    if (foundMesh?.userData["name"].includes("电源屏")) {
      // 直接创建一个占位 Object3D 并弹出场景模型
      const placeholderObject = new THREE.Object3D();
      this.sceneThreeModelPop(placeholderObject, targetPosition);

      // 禁用轨道控制
      this.app.orbitControls.enabled = false;
      return; // 提前返回，避免进入下方 `traverse()`
    }

    // 遍历第一层克隆组，查找 userData.code 匹配的模型
    this.layerOneCloneGroup.traverse((node) => {
      if (node.userData["code"] === item) {
        const clonedModel = cloneObject(node, false);

        this.sceneThreeModelPop(clonedModel, targetPosition);
        this.app.orbitControls.enabled = false;

        // 隐藏选中的模型
        this.layerTwoHiddenModel = node;
        node.visible = false;
      }
    });
  }

  // 告警列表点击
  OnDataServiceChange(item: any) {
    this.cardAlarmItems = item;
    if (this.currentModel?.userData["code"] == item.monitorEqupCode) return;

    if (this.currentSceneNumber == 1) {
      // 收回板卡
      this.takeBackCard();
      this.isNameShown = false;
      setTimeout(() => {
        const boardCard =
          this.globalDataStructure.boardCardMap[item.monitorEqupCode];
        if (boardCard) {
          // 打开该板卡所属柜门
          this.cabinetName = boardCard.cabinetName;
          this.openTheDoor(this.cabinetName, this.modelGroup);
          this.isCardShow = true;
          this.refreshCardModalPos();
          this.currentSelModelPosition.copy(boardCard.model.position);
          this.boardBoundingBoxMesh = createSurroundWireFrame(
            boardCard.model,
            this.wireFrameGroup
          );
          // 弹出板卡
          if (this.currentModel != boardCard.model) {
            const cardWorldPosition = new THREE.Vector3();
            cardWorldPosition
              .copy(boardCard.model.position)
              .applyMatrix4(boardCard.model.parent!.matrix); // 模型坐标转为世界坐标
            this.currentSelModelPosition = cardWorldPosition;
            popUpAnimation(
              boardCard.model.position,
              this.boardBoundingBoxMesh.position
            );
            flyToCurrentCard(this.app.orbitControls, cardWorldPosition);
            this.currentModel = boardCard.model;
            this.currentSceneNumber = 3;
          }
        } else {
          this.isCardShow = true;
        }
      });
    }
  }

  // 获取站点数据:
  handleSectionId() {
    this.selectedValue = this.optionList.find(
      (item) => item.value == this.sectionCode
    );

    this.oldSelectedValue = cloneDeep(this.selectedValue);

    const stationName = this.selectedValue?.label.replace("联锁区", "");

    const section = this.allLineSectionData.find((item) => {
      return item.stationName.includes(stationName);
    });

    this.sectionId = section?.sectionId;
    this.stationCode = section?.stationCode;
  }

  async getStationData(): Promise<void> {
    try {
      const data = await this.service
        .queryStationList({ lineId: this.lineId })
        .toPromise();

      data.forEach((item: any) => {
        this.allLineSectionData.push({
          stationName: item.stationName,
          sectionId: item.sectionId,
          stationCode: item.stationCode,
        });
      });

      const sections = this.user.getStationByLine(this.lineCode);

      this.optionList = sections.map((item) => {
        return {
          label: item.sectionName,
          value: item.sectionCode,
          sectionCode: item.sectionCode,
        };
      });
    } catch (error) {
      console.error("获取不到queryStationList数据", error);
    }
  }

  // 回到初始坐标 获取相机坐标---------------------------------------------------------------
  backToInitPosition() {
    if (this.currentSceneNumber == 1) {
      this.isNameShown = false;
      if (this.cabinetName) {
        this.closeTheDoor(this.cabinetName, this.modelGroup);
        this.cabinetName = "";
      }
      this.takeBackCard();
      gsap.to(this.app.orbitControls.target, {
        x: 1.788,
        y: 2.37,
        z: -0.446,
        duration: 0.5,
      });
      gsap.to(this.app.orbitControls.object.position, {
        x: 1.78,
        y: 5.7,
        z: 4.23,
        duration: 0.5,
      });
      this.currentModel = undefined;
    }
  }

  // 板卡关闭事件
  onDeviceStatusChange1() {
    this.currentSceneNumber = 1;
    this.isCardShow = false;
  }

  ngOnInit() {
    this.getStationData()
      .then(() => {
        const isLoad = this.getRoomSceneJson();
        if (isLoad) {
          this.requestSceneData(this.topic.svgFileUrl);
          modifyCacheState("room");
        }
      })
      .catch((error) => {
        console.error("错误发生在这个getStationData函数", error);
      });
  }

  ngAfterViewInit() {
    this.initThree();
    this.animate();
    if (!isCache.room) {
      this.loadingAnimate();
    } else {
      this.sceneLoaded = true;
    }
  }

  navigate(url: string) {
    this.router.navigate([`/${url}`], {});
  }

  roof!: THREE.Object3D;

  // 初始化场景
  initThree() {
    const container = document.getElementById("container");
    this.container = container!;
    this.app = new App(container!);
    this.app.setCameraPosition(1.78, 5.7, 4.23);
    this.app.orbitControls.target.set(1.78, 2.37, -0.446);
    addSceneLight(this.app.scene);
    this.app.orbitControls.update();
    this.app.orbitControls.maxDistance = 9;
    this.app.scene.background = new THREE.Color(0xcccccc);

    this.app.scene.fog = new THREE.Fog(0xcccccc, 5, 1000);

    this.app.viewingAngleControl();

    this.app.addBackground("sunflowers_puresky");

    // 模型组
    this.app.scene.add(this.modelGroup);
    // 线框组
    this.app.scene.add(this.wireFrameGroup);
    // 文字组
    this.app.scene.add(this.textBoard);
    // 报警组
    this.app.scene.add(this.alarmGroup);

    // 添加鼠标事件监听器
    this.app.renderer.domElement.addEventListener(
      "mousedown",
      this.onMouseDownBind
    );
    this.app.renderer.domElement.addEventListener(
      "mouseup",
      this.onMouseUpBind
    );
    this.app.renderer.domElement.addEventListener(
      "dblclick",
      this.onDblClickBind
    );
    this.app.renderer.domElement.addEventListener(
      "contextmenu",
      function (event) {
        event.preventDefault();
      }
    );

    // 第一人称控制
    this.firstPerson = new TourControls(
      this.app.scene,
      this.app.camera,
      this.app.renderer.domElement,
      this.modelGroup.children,
      {
        fixHeight: false,
        raycasterAdjust: false,
      }
    );

    this.firstPerson.enabled = false;

    // 第三人称控制
    this.threePerson = this.app.orbitControls;
    this.controls = this.threePerson;

    // 增加蒙层
    const geometry = new THREE.PlaneGeometry(40, 40);
    const material = new THREE.MeshBasicMaterial({
      color: 0x000000,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.4,
    });

    this.mask1 = new THREE.Mesh(geometry, material);
    this.mask2 = new THREE.Mesh(geometry, material);
  }

  /**
   *  获取页面数据逻辑
   * **/

  // 提取一个更新报警卡和修改边界框颜色的公共方法
  private updateBoardCard(
    name: string,
    rawValue: string,
    isError: boolean,
    itemName: string,
  ): void {
    const itemObject = this.checkAndParse(rawValue);
    const status = this.getStatus(itemObject, name);
    this.alarmCard[name] = {
      id: name,
      statusValue: status,
      isError,
      itemValue: rawValue,
      itemName: itemName
    };
    modifyBoundingBoxColor(
      [{ id: name, statusValue: status, isError }],
      this.boardCardBox
    );
  }

  // 提取一个更新温湿度环境监控数据的方法，确保 null 值时显示为空字符串
  private updateEnvironmentalMonitor(
    name: string,
    itemName: string,
    rawValue: string | null
  ): void {
    // 如果值为 null，则转换为空字符串
    const value = rawValue === null ? "" : rawValue;
    // 使用严格匹配 name 进行查找（注意：如果原先使用的是包含匹配，可调整此处逻辑）
    const monitorIndex = this.environmentalMonitor.findIndex(
      (object) => object.name === name
    );
    if (monitorIndex !== -1) {
      if (itemName.includes(config.temperature)) {
        this.environmentalMonitor[monitorIndex].wd = value;
      } else if (itemName.includes(config.humidity)) {
        this.environmentalMonitor[monitorIndex].sd = value;
      }
      if (this.updateCabinetText) {
        this.updateCabinetText(this.environmentalMonitor[monitorIndex]);
      }
    } else {
      const newMonitor = {
        name,
        wd: itemName.includes(config.temperature) ? value : "",
        sd: itemName.includes(config.humidity) ? value : "",
      };
      this.environmentalMonitor.push(newMonitor);
      if (this.updateCabinetText) {
        this.updateCabinetText(newMonitor);
      }
    }
  }

  requestCardStatusDataAll() {
    this.service
      .QueryMonitorRoomData({
        themeCode: this.topicCode,
        lineCode: this.lineCode,
      })
      .subscribe((res: any[]) => {
        res.forEach(
          (item: {
            itemId: string;
            itemValue: string | null;
            itemName: string;
            isError: boolean;
          }) => {
            const [, name] = item.itemId.split("-");
            if (this.boardCardBox[name]) {
              console.log('updateBoardCard1111');

              // 调用公共方法更新报警卡数据和边界框
              this.updateBoardCard(name, item.itemValue, item.isError, item.itemName);

            } else if (
              item.itemName.includes(config.temperature) ||
              item.itemName.includes(config.humidity)
            ) {
              // 处理温湿度，先获取干净的监控名称
              const names = item.itemName.split(".");
              const monitorName = names[0];
              this.updateEnvironmentalMonitor(
                monitorName,
                item.itemName,
                item.itemValue
              );
            }
          }
        );
        this.changeDetectorRef.markForCheck();
        this.changeDetectorRef.detectChanges();
      });
  }
  // webSocket增量数据订阅
  initStompService() {
    this.topicCode = this.topic.themeCode;
    this.crrcWebsocketService.connect(
      `${this.lineCode}/${this.topicCode}/${this.user.userName}`
    );
    this.socketClient = this.crrcWebsocketService.messageSubject.subscribe(
      (data: any) => {
        this.onSubscribe(data);
      }
    );
  }

  /**
   * 推送消息处理
   * @param data
   */
  onSubscribe(data: any) {
    try {
      if (!data || data.length === 0) {
        return;
      }
      const res = JSON.parse(data.data);
      const [, name] = res.itemId.split("-");

      if (this.boardCardBox[name]) {
        this.updateBoardCard(name, res.itemValue, res.isError, res.itemName);
      } else if (
        res.itemName.includes(config.temperature) ||
        res.itemName.includes(config.humidity)
      ) {
        // 处理温湿度数据，注意：这里直接使用等于名称进行匹配
        const names = res.itemName.split(".");
        const monitorName = names[0];
        this.updateEnvironmentalMonitor(
          monitorName,
          res.itemName,
          res.itemValue
        );
      }
      this.changeDetectorRef.markForCheck();
      this.changeDetectorRef.detectChanges();
    } catch (error) {
      // 错误处理逻辑（可根据需求添加日志）
    }
  }

  LIGHT_ON_COLOR = 0xffff02; // 灯亮的颜色
  LIGHT_OFF_COLOR = 0xfffff0; // 灯灭的颜色

  // 根据返回值类型的不同去判断当前模型因该是哪种状态
  getStatus(itemObject, name) {
    if (typeof itemObject === "boolean") {
      return itemObject ? config.fault : config.normal;
    } else if (itemObject === null) {
      return null;
    } else if (typeof itemObject === "number") {
      return (status = this.getBankaStatus(name, itemObject));
    } else if (typeof itemObject === "object") {
      const status =
        itemObject._error_ === "true" ? config.fault : config.normal;

      if (
        this.switchLight &&
        this.layerTwoCloneGroup &&
        this.layerTwoHiddenModel.userData["code"] === name
      ) {
        this.updateCurrentDeviceLampDisplayData(itemObject);
      }
      return status;
    }
    return null; // 默认返回值
  }

  // 添加灯显数据结构的逻辑
  addLampDisplayDataStructure(model: THREE.Object3D) {
    // 找到模型上面的灯组
    const lightGroup = findMeshByLightName(model, "Deng");
    let lightMap = {};

    if (lightGroup) {
      // 灯组的数据结构
      // @ts-ignore
      const lightList = lightGroup?.children.map((node: THREE.Object3D) => {
        if (node instanceof THREE.Mesh) {
          return {
            name: node.name,
            model: node,
          };
        }
      });
      // 转为对象存储
      return (lightMap = keyBy(lightList, "name"));
    } else {
      return {};
    }
  }

  updateCurrentDeviceLampDisplayData(itemObject) {
    if (this.layerTwoCloneGroup) {
      const cardName = this.layerTwoHiddenModel?.userData["code"];
      const lightMap = this.globalDataStructure.boardCardMap[cardName].lightMap;

      Object.entries(itemObject).forEach(([key, value]) => {
        if (lightMap[key]) {
          const lightMesh = lightMap[key].model
            .material as THREE.MeshBasicMaterial;
          const colorValue =
            value === "1" ? this.LIGHT_ON_COLOR : this.LIGHT_OFF_COLOR;
          lightMesh.color.set(colorValue);
        }
      });
    }
  }

  checkAndParse(data) {
    if (typeof data === "string") {
      try {
        return JSON.parse(data);
      } catch (e) {
        console.warn("数据不是有效的JSON格式，未进行解析。");
        return data;
      }
    }
    return data; // 如果不是字符串，直接返回
  }

  // 创建板卡包围盒
  createDeviceBox(modelInfo: ModelInfo, object3D: THREE.Object3D) {
    // 如果名称中包含 "DYP"，直接使用当前模型，无需计算包围盒
    if (modelInfo.name.includes("DYP")) {
      const dypMesh = findMeshWithUserDataName(object3D, THREE.Mesh);
      if (dypMesh) {
        this.boardCardBox[modelInfo.code] = { model: dypMesh };
      }
      return;
    }

    // 定义需要匹配的关键词数组
    const keywords = ["WangKou", "BanKa", "服务器"];

    // 如果名称不包含关键词，则直接退出
    const isMatch = keywords.some((keyword) =>
      modelInfo.name.includes(keyword)
    );
    if (!isMatch) return;

    // 计算包围盒（剥离父节点变换，但保留自身变换）
    boundingCalculator.calculateWithoutParentTransform(object3D);

    // 创建包围盒的线条材质（可考虑将材质缓存以提升性能）
    const boxMaterial = new THREE.MeshBasicMaterial({
      color: 0xcccccc,
      opacity: 0.45,
      transparent: true,
    });

    // 生成包围盒 Mesh（geometry 应为预定义的几何体）
    const boundingBoxMesh = new THREE.Mesh(geometry, boxMaterial);

    // 将计算结果写入包围盒 Mesh 中
    boundingCalculator.writeToBoxObject(boundingBoxMesh);

    // 重置计算器状态，避免污染后续计算
    boundingCalculator.reset();

    // 微调包围盒尺寸，防止重叠（可根据需要调整）
    boundingBoxMesh.scale.addScalar(0.001);

    // 将包围盒添加到原模型的父节点上
    object3D.parent!.add(boundingBoxMesh);

    // 保存生成的包围盒到报警盒记录中
    this.boardCardBox[modelInfo.code] = { model: boundingBoxMesh };
  }

  // 返回二维场景
  toTwoDimension() {
    const code = localStorage.getItem("2DCode");
    this.router.navigate(["/monitoring/station"], {
      queryParams: { code: code },
    });
  }

  // 获取设备室场景json
  getRoomSceneJson() {
    this.handleSectionId();

    let topic = this.user.getTopicBySectionAndStationAndType(
      this.lineCode,
      this.sectionCode,
      this.stationCode,
      "SBF3D"
    );

    if (topic) {
      this.themeId = topic.id;
      this.topic = topic;
      // console.log('topic', topic);

      if (!topic.svgFileUrl) {
        this.message.warning("未找到场景数据");
        return false;
      } else {
        this.topicCode = topic.themeCode;
        // setTimeout(() => {

        // }, 8000);
        return true;
      }
    } else {
      this.message.warning("未找到场景数据");
      return false;
    }
  }

  // 显示弹窗-------------------------------------------------------------------

  // 板卡弹窗
  refreshCardModalPos() {
    if (this.cardModalRef) {
      const deepEle = this.cardModalRef.nativeElement;
      this.renderer.setStyle(deepEle, "left", ` ${this.positions.x - 460}px`);
      this.renderer.setStyle(deepEle, "top", `${this.positions.y - 300}px`);
    }
  }

  // 设备名称弹窗
  refreshModalNamePos() {
    if (this.modelNameRef) {
      const deepEle = this.modelNameRef.nativeElement;
      this.renderer.setStyle(deepEle, "left", `${this.mousePosition.x + 20}px`);
      this.renderer.setStyle(deepEle, "top", `${this.mousePosition.y}px`);
    }
  }

  /***
   *
   *  鼠标点击逻辑--------------------------------------------------------------
   *
   * */

  hasMoved = false;
  mouseLeftDown = false;
  rightMouseDown = false;

  onMouseDownBind = this.onMouseDown.bind(this);
  onMouseUpBind = this.onMouseUp.bind(this);
  onDblClickBind = this.onDblClick.bind(this);
  onPointerMoveBind = this.onPointerMove.bind(this);
  onWheelBind = this.onWheel.bind(this);

  // 鼠标按下事件监听
  async onMouseDown(event: MouseEvent) {
    this.hasMoved = false;
    this.mouseLeftDownPosition = { x: event.offsetX, y: event.offsetY };
    if (this.currentSceneNumber == 2 || this.currentSceneNumber == 3) {
      // 判断是左键按下
      if (event.button === 0) {
        this.mouseLeftDown = true;
      }
    }
    // 判断是否是右键按下
    if (event.button === 2) {
      this.rightMouseDown = true;
      this.mouseLeftDownPosition = { x: event.offsetX, y: event.offsetY };
    }
  }

  // 板卡弹出前位置
  BoardHiddenPosition: THREE.Vector3 = new THREE.Vector3();

  mouseLeftDownPosition = { x: 0, y: 0 };

  // 鼠标抬起事件监听
  onMouseUp(event: MouseEvent) {
    const cameraPosition = this.app.orbitControls.object.position.clone();
    // 判断是否左键抬起
    if (event.button === 0) {
      const cameraDirection = new THREE.Vector3(0, 0, -1);
      cameraDirection.applyQuaternion(this.app.orbitControls.object.quaternion);
      // 如果当前是层级为1，&&不是第一人称视角&&不是鼠标move
      if (
        this.currentSceneNumber === 1 &&
        !this.isFirstPerson &&
        !this.hasMoved
      ) {
        const modelPosition = cameraPosition
          .clone()
          .add(cameraDirection.clone().multiplyScalar(5));
        // 处理层级为1的模型点击
        this.handleSceneOneClick(event, modelPosition);
      } else if (this.currentSceneNumber === 2) {
        if (event.button == 0) this.mouseLeftDown = false;
        if (this.hasMoved) return;
        // 处理层级为二的模型点击
        this.handleSceneTwoClick(event, cameraPosition, cameraDirection);
      } else if (this.currentSceneNumber === 3) {
        this.mouseLeftDown = false;
      }
      // 判断右键抬起
    } else if (event.button === 2) {
      this.rightMouseDown = false;
    }
  }

  // scene1点击处理
  handleSceneOneClick(event: MouseEvent, modelPosition: THREE.Vector3) {
    // 获取屏幕的坐标
    this.mouse.x = (event.offsetX / this.container.clientWidth) * 2 - 1;
    this.mouse.y = -(event.offsetY / this.container.clientHeight) * 2 + 1;
    // 判断当前点击模型（根据鼠标位置以及相机的数据判断出当前点击的是哪个模型）
    this.raycaster.setFromCamera(this.mouse, this.app.camera);
    const intersects = this.raycaster.intersectObject(this.modelGroup, true);
    // 根据光线检测器判断鼠标点击焦点，返回的是一个数组，默认[0]的是当前想要选中的模型
    if (intersects.length > 0) {
      const object = intersects[0].object;
      // 需要判断当前点击的模型类型是Mesh
      if (object instanceof THREE.Mesh) {
        // 寻找当前点击模型的根节点（以机柜为例，我们识别到的不是机柜本身，而是机柜下面的零部件（子节点））
        const model = findModelRootNode(object);
        if (model) {
          const userData = model.userData as ModelUserData;
          // 判断点击的是机柜，然后进行逻辑处理
          if (userData.name.includes(config.cabinet)) {
            const modelClone = cloneObject(model, false);
            modelClone?.traverse((node) => {
              // @ts-ignore
              if (
                node instanceof THREE.Mesh &&
                node.children.length === 0 &&
                (node as any)._derivedMaterial && // 使用 any 规避类型检查
                (node as any)._private_text === undefined
              ) {
                node.visible = false;
              }
            });

            this.layerOneHiddenModel = model;
            this.handleCabinetClick(modelClone, userData.name, modelPosition);
          }
        }
      }
    }
  }

  //  scene2点击处理
  handleSceneTwoClick(
    event: MouseEvent,
    cameraPosition: THREE.Vector3,
    cameraDirection: THREE.Vector3
  ) {
    this.mouse.x = (event.offsetX / this.container.clientWidth) * 2 - 1;
    this.mouse.y = -(event.offsetY / this.container.clientHeight) * 2 + 1;
    this.raycaster.setFromCamera(this.mouse, this.app.camera);
    const intersects = this.raycaster.intersectObject(this.scene2, true);

    if (intersects.length > 0) {
      // 这里是板卡点击操作，之所以要拿intersects[1]是因为板卡上面会有一层最小包围盒，需要识别的是下一层
      const object = intersects[1]?.object;
      if (object instanceof THREE.Mesh) {
        const node = findModelRootNode(object);
        if (node) {
          const userData = node.userData as ModelUserData;

          // 判断点击的是BanKa与Device开头命名的模型
          const keywords = [config.modelName.cardName, config.modelName.device];
          const isMatch = keywords.some((keyword) =>
            userData.name.includes(keyword)
          );

          if (isMatch) {
            const destination = cameraPosition
              .clone()
              .add(cameraDirection.clone().multiplyScalar(1.5));
            this.handleBanKaClick(node, node, destination);
          }
          if (userData.code) {
            setTimeout(() => {
              this.sidebarRightComponent.requestDeviceData(userData.code);
            });
          }
        }
      }
    }
  }

  // 处理scene1点击机柜逻辑
  handleCabinetClick(
    model: THREE.Object3D,
    modelName: string,
    modelPosition: THREE.Vector3
  ) {
    const cabinet = this.globalDataStructure.cabinets.find(
      (item) => item.modelName === modelName
    );
    if (cabinet) {
      if (this.currentSceneNumber == 1) this.executeFilterFunction(modelName);

      this.sceneTwoModelPop(model, modelPosition, cabinet.center);

      this.layerOneHiddenModel!.visible = false;
      this.app.orbitControls.enabled = false;
      this.controls = this.threePerson;
      this.isFirstPerson = false;
    }
  }

  // 处理scene2点击板卡逻辑
  handleBanKaClick(
    modelClone: THREE.Object3D,
    node: THREE.Object3D,
    destination: THREE.Vector3
  ) {
    this.sceneThreeModelPop(modelClone, destination);
    this.app.orbitControls.enabled = false;
    this.layerTwoHiddenModel = node;
    node.visible = false;

    if (this.isNameShown) {
      this.isNameShown = false;
      this.displayModelCode = "";
      this.changeDetectorRef.markForCheck();
      this.changeDetectorRef.detectChanges();
    }
  }

  async onDblClick(event: MouseEvent) {
    // 判断当前层级（1为默认层级，2为机柜弹出层级，3为板卡弹出层级）
    if (this.currentSceneNumber == 1) {
      return;
    } else if (this.currentSceneNumber == 2) {
      // 获取弹出前位置，将模型放回弹出前位置
      const position = this.layerOneHiddenModel!.position.clone().add(
        this.globalDataStructure.cabinets[0].center
      );
      // 弹出时会有旋转，应用初始位置旋转，收回时同样需要旋转回来。
      applyQuaternionRotation(
        this.layerOneCloneGroup!,
        this.layerOneHiddenModel!.quaternion,
        0.5
      );

      await positionTransition(this.layerOneCloneGroup!.position, position);
      // 删除scene2场景内增加的模型
      while (this.scene2.children.length > 0) {
        this.scene2.remove(this.scene2.children[0]);
      }
      // 显示被隐藏的一层模型，将变量指向为空，方便进行下一次弹出操作。
      if (this.layerOneHiddenModel) {
        this.layerOneHiddenModel.visible = true;
        this.layerOneHiddenModel = undefined;
        this.layerOneCloneGroup = undefined;
      }
      this.currentSceneNumber = 1;
      // 删除监听事件
      this.app.renderer.domElement.removeEventListener(
        "wheel",
        this.onWheelBind
      );
      this.cabinetDeltaYAccumulated = 0; // 缩放清0
      // 将orbitControls解除禁制
      this.app.orbitControls.enabled = true;
    } else if (this.currentSceneNumber == 3) {
      await positionTransition(
        this.layerTwoCloneGroup!.position,
        this.BoardHiddenPosition
      );
      while (this.scene3.children.length > 0) {
        this.scene3.remove(this.scene3.children[0]);
      }
      if (this.layerTwoHiddenModel) {
        this.layerTwoHiddenModel.visible = true;
        this.layerTwoHiddenModel = undefined;
        this.layerTwoCloneGroup = undefined;
      }
      this.currentSceneNumber = 2;
      this.boardCardDeltaYAccumulated = 0; // 缩放清0
      this.isLightShow = false; // 关闭灯显按钮
      clearInterval(this.timer); // 清除灯显计时器
      this.switchLight = false;
      const userData = this.layerOneHiddenModel.userData as ModelUserData;
      this.executeFilterFunction(userData.name);
    }
  }

  isInteractPromptVisible: boolean = false; // 是否显示交互提示
  interactPromptText: string = ""; // 交互提示文本
  currentHoveredCabinet: string = ""; // 当前悬停的机柜名称
  openedCabinets: Set<string> = new Set(); // 存储已打开的机柜

  // 添加切换柜门状态的方法
  toggleCabinetDoor(cabinetName: string) {
    if (this.openedCabinets.has(cabinetName)) {
      // 关闭柜门
      this.closeTheDoor(cabinetName, this.modelGroup);
      this.openedCabinets.delete(cabinetName);
      this.interactPromptText = "按 F 打开柜门";
    } else {
      // 打开柜门
      this.openTheDoor(cabinetName, this.modelGroup);
      this.openedCabinets.add(cabinetName);
      this.interactPromptText = "按 F 关闭柜门";
    }
    this.changeDetectorRef.markForCheck();
    this.changeDetectorRef.detectChanges();
  }

  // 鼠标移动事件
  onPointerMove(event: MouseEvent) {
    this.updateMousePosition(event);

    if (this.rightMouseDown) {
      this.handleRightMousePan(event);
    } else if (this.hasMouseMovedSignificantly(event)) {
      this.mouseLeftDownPosition = { x: event.offsetX, y: event.offsetY };
      this.hasMoved = true;

      this.raycaster.setFromCamera(this.mouse, this.app.camera);

      switch (this.currentSceneNumber) {
        case 1:
          this.handleSceneOneInteraction();
          break;
        case 2:
          this.handleSceneTwoInteraction(event);
          break;
        case 3:
          this.handleSceneThreeInteraction(event);
          break;
      }
    }
  }

  updateMousePosition(event: MouseEvent) {
    this.mousePosition.x = event.offsetX;
    this.mousePosition.y = event.offsetY;
    this.mouse.x = (event.offsetX / this.container.clientWidth) * 2 - 1;
    this.mouse.y = -(event.offsetY / this.container.clientHeight) * 2 + 1;
  }

  hasMouseMovedSignificantly(event: MouseEvent) {
    const distanceX = Math.abs(event.offsetX - this.mouseLeftDownPosition.x);
    const distanceY = Math.abs(event.offsetY - this.mouseLeftDownPosition.y);
    return distanceX > 5 || distanceY > 5;
  }

  handleRightMousePan(event: MouseEvent) {
    const { right, up } = this.calculateCameraDirection(this.app.camera);
    let rightMove = right.clone().multiplyScalar(event.movementX * 0.003);
    let upMove = up.clone().multiplyScalar(event.movementY * 0.003);

    if (this.currentSceneNumber === 2 && this.layerOneCloneGroup) {
      this.layerOneCloneGroup.position.add(rightMove).add(upMove);
    } else if (this.currentSceneNumber === 3 && this.layerTwoCloneGroup) {
      this.layerTwoCloneGroup.position.add(rightMove).add(upMove);
    }
  }

  handleSceneOneInteraction() {
    if (this.isCardShow) return;

    let intersects = this.raycaster.intersectObject(this.modelGroup, true);
    if (intersects.length > 0) {
      this.handleObjectSelection(intersects[0].object);
    } else {
      this.resetSelectionState();
    }
  }

  handleSceneTwoInteraction(event: MouseEvent) {
    if (this.layerOneCloneGroup && !this.onMouseDown) {
      let object = this.rayCastIntersect(
        this.layerOneCloneGroup,
        this.raycaster,
        1
      );
      if (object) this.updateSelectionState(object);
    } else if (this.mouseLeftDown && this.layerOneCloneGroup) {
      this.rotateLayer(this.layerOneCloneGroup, event);
    }
  }

  handleSceneThreeInteraction(event: MouseEvent) {
    if (this.mouseLeftDown && this.layerTwoCloneGroup) {
      this.rotateLayer(this.layerTwoCloneGroup, event);
    }
  }

  handleObjectSelection(object: THREE.Object3D) {
    if (!(object instanceof THREE.Mesh)) {
      this.resetSelectionState();
      return;
    }

    if (this.boardBoundingBoxMesh) {
      this.wireFrameGroup.remove(this.boardBoundingBoxMesh);
    }

    const mesh = findModelRootNode(object);
    if (!mesh) return;

    const type = judgeModelType(mesh);
    if (mesh.userData["name"] && type) {
      this.currentSelModelPosition.copy(mesh.position);
      this.displayModelCode = mesh.userData["name"].replace("机柜_", "");
      this.boardBoundingBoxMesh = createSurroundWireFrame(
        mesh,
        this.wireFrameGroup
      );
      this.isNameShown = true;

      if (this.isFirstPerson && mesh.userData["name"].includes("机柜_")) {
        this.currentHoveredCabinet = mesh.userData["name"];
        this.isInteractPromptVisible = true;
        this.interactPromptText = this.openedCabinets.has(
          this.currentHoveredCabinet
        )
          ? "按 F 关闭柜门"
          : "按 F 打开柜门";
      }
    } else {
      this.resetSelectionState();
    }

    this.triggerUIUpdate();
  }

  updateSelectionState(object: THREE.Object3D) {
    if (object instanceof THREE.Mesh) {
      const mesh = findModelRootNode(object);
      if (!mesh) return;

      const type = judgeModelType(mesh);
      if (mesh.userData["code"] && type) {
        this.displayModelCode = mesh.userData["code"];
        this.isNameShown = true;
      } else {
        this.resetSelectionState();
      }
    } else {
      this.resetSelectionState();
    }

    this.triggerUIUpdate();
  }

  resetSelectionState() {
    this.isNameShown = false;
    this.displayModelCode = "";
    if (this.isFirstPerson) {
      this.isInteractPromptVisible = false;
      this.currentHoveredCabinet = "";
    }
  }

  rotateLayer(layerGroup: THREE.Object3D, event: MouseEvent) {
    if (!layerGroup) return;

    let vector = new THREE.Vector3(event.movementY, event.movementX, 0);
    vector.applyQuaternion(this.app.camera.quaternion);

    const deltaEuler = new THREE.Euler(
      0.005 * vector.x,
      0.005 * vector.y,
      0.005 * vector.z,
      "XYZ"
    );
    const deltaQuaternion = new THREE.Quaternion().setFromEuler(deltaEuler);
    layerGroup.quaternion.multiplyQuaternions(
      deltaQuaternion,
      layerGroup.quaternion
    );

    if (this.isNameShown) {
      this.resetSelectionState();
      this.triggerUIUpdate();
    }
  }

  triggerUIUpdate() {
    this.changeDetectorRef.markForCheck();
    this.changeDetectorRef.detectChanges();
  }

  rayCastIntersect(
    scene: THREE.Object3D,
    raycaster: THREE.Raycaster,
    index = 0
  ) {
    const intersects = raycaster.intersectObjects(scene.children, true);
    // 识别板卡时，前方有一层Box遮罩，导致识别不到模型，需要识别到第二层。
    return intersects.length > 0 ? intersects[index].object : null;
  }

  //计算相机移动
  calculateCameraDirection(camera: THREE.Camera): {
    right: THREE.Vector3;
    up: THREE.Vector3;
  } {
    const cameraDirection = new THREE.Vector3(0, 0, -1);
    const up = new THREE.Vector3(0, 1, 0);
    cameraDirection.applyQuaternion(camera.quaternion).normalize();
    const right = new THREE.Vector3()
      .crossVectors(cameraDirection, up)
      .normalize();
    const cameraUp = new THREE.Vector3().crossVectors(cameraDirection, right);

    return { right, up: cameraUp };
  }

  // 缩放值积累
  cabinetDeltaYAccumulated = 0;
  boardCardDeltaYAccumulated = 0;

  // 鼠标滚轮事件，用来控制模型弹出后的缩放
  onWheel(event: WheelEvent) {
    // 禁止默认事件
    event.preventDefault();
    if (this.currentSceneNumber == 2) {
      this.cabinetDeltaYAccumulated += event.deltaY * 0.001;
      if (this.cabinetDeltaYAccumulated > 0.5) {
        this.cabinetDeltaYAccumulated = 0.5;
      } else if (this.cabinetDeltaYAccumulated < -3) {
        this.cabinetDeltaYAccumulated = -3;
      }
      let scale = 1 - this.cabinetDeltaYAccumulated;
      this.layerOneCloneGroup!.scale.set(scale, scale, scale);
    } else if (this.currentSceneNumber == 3) {
      // 控制缩放率
      this.boardCardDeltaYAccumulated += event.deltaY * 0.001;
      // 想要调整缩放的最大最小值可以在这里修改
      // 缩放最小倍数
      if (this.boardCardDeltaYAccumulated > 0.5) {
        this.boardCardDeltaYAccumulated = 0.5;
        // 放大最大倍数
      } else if (this.boardCardDeltaYAccumulated < -3) {
        this.boardCardDeltaYAccumulated = -3;
      }
      let scale = 1 - this.boardCardDeltaYAccumulated;
      // 应用模型的缩放
      this.layerTwoCloneGroup!.scale.set(scale, scale, scale);
    }
  }

  // 场景2模型弹出
  sceneTwoModelPop(
    model: THREE.Object3D,
    modelPosition: THREE.Vector3,
    center: THREE.Vector3
  ) {
    const group = new THREE.Group();
    // 复制模型 的位置给 group
    group.position.copy(model.position);
    model.position.setLength(0);
    // 保存这个group
    group.add(model);

    // 应用包围盒中心向量到 复制模型 和 group 上，使旋转中心移动到包围盒中心
    group.position.add(center);
    model.position.sub(center);

    // 计算蒙版位置
    const cameraPosition = this.app.orbitControls.object.position.clone();
    const cameraDirection = new THREE.Vector3(0, 0, -1);
    cameraDirection.applyQuaternion(this.app.orbitControls.object.quaternion);
    const position = cameraPosition.add(
      cameraDirection.clone().multiplyScalar(10)
    );
    this.mask1?.position.set(position.x, position.y, position.z);
    this.layerOneCloneGroup = group;
    this.currentSceneNumber = 2;
    this.isNameShown = false;
    this.app.renderer.domElement.addEventListener("wheel", this.onWheelBind);
    this.mask1!.position;
    this.scene2.add(group);

    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444);
    const lightPosition = cameraPosition.add(
      cameraDirection.clone().multiplyScalar(-100)
    );
    hemiLight.position.copy(lightPosition);
    // 平行光
    const dirLight1 = new THREE.DirectionalLight(0xffffff, 1);
    dirLight1.position.copy(lightPosition);
    // 环境光
    const ambLight = new THREE.AmbientLight(0xffffff, 2);
    this.scene2.add(hemiLight);
    this.scene2.add(dirLight1);
    this.scene2.add(ambLight);

    applyQuaternionRotation(
      this.mask1!,
      this.app.orbitControls.object.quaternion,
      0
    );
    this.scene2.add(this.mask1!);

    // 四元数插值（球面线性插值）
    applyQuaternionRotation(
      group,
      this.app.orbitControls.object.quaternion,
      0.5
    );
    gsap.to(group.position, {
      x: modelPosition.x,
      y: modelPosition.y,
      z: modelPosition.z,
      duration: 0.5,
    });

    const userData = model.userData as ModelUserData;
    this.openTheDoor(userData.name, this.scene2);
  }

  // 场景3模型弹出
  sceneThreeModelPop(model: THREE.Object3D, destination: THREE.Vector3) {
    const modelPosition = model.position;

    const modelClone = cloneObject(model, false);
    modelClone.position.setLength(0);
    modelClone.rotation.set(0, 0, 0, "XYZ");
    modelClone.scale.set(1, 1, 1);

    // 计算出板卡的包围盒中心点
    box3.setFromObject(modelClone);
    const center = new THREE.Vector3();
    box3.getCenter(center);

    // 复制模型 的位置给 group
    const group = new THREE.Group();

    // 复制模型 的位置给 group
    group.position.copy(modelPosition);

    // 保存这个group
    group.add(modelClone);
    group.position.add(center);
    modelClone.position.sub(center);

    const matrixWorldInvert =
      this.layerOneCloneGroup!.children[0].matrixWorld.clone();
    group.position.applyMatrix4(matrixWorldInvert);
    // 模型坐标转为世界坐标
    this.BoardHiddenPosition.copy(group.position);

    // 计算蒙版2位置
    const rotation = this.mask1!.rotation;
    const cameraPosition = this.app.orbitControls.object.position.clone();
    const cameraDirection = new THREE.Vector3(0, 0, -1);
    cameraDirection.applyQuaternion(this.app.orbitControls.object.quaternion);
    const mask2Position = cameraPosition.add(
      cameraDirection.clone().multiplyScalar(10)
    );
    this.mask2?.position.set(mask2Position.x, mask2Position.y, mask2Position.z);
    this.mask2?.rotation.copy(rotation);

    this.BoardHiddenPosition.copy(group.position);
    this.layerTwoCloneGroup = group;
    // 灯珠显示
    this.layerTwoCloneGroup.traverse((node) => {
      if (node.userData["name"] == "L") {
        node.visible = true;
      }
    });
    this.currentSceneNumber = 3;

    const userData = modelClone.userData as ModelUserData;
    this.isLightShow =
      this.globalDataStructure.boardCardMap[userData.code] === undefined ||
        JSON.stringify(
          this.globalDataStructure.boardCardMap[userData.code]?.lightMap
        ) === "{}"
        ? false
        : true;

    this.scene3.add(this.mask2!);
    this.scene3.add(group);
    addSceneLight(this.scene3, 2, 1);

    // 四元数插值（球面线性插值）
    applyQuaternionRotation(
      group,
      this.app.orbitControls.object.quaternion,
      0.5
    );
    gsap.to(group.position, {
      x: destination.x,
      y: destination.y,
      z: destination.z,
      duration: 0.5,
    });

    this.changeDetectorRef.markForCheck();
    this.changeDetectorRef.detectChanges();
  }

  cabinetTextList: DynamicTextSprite[] = [];

  // 创建机柜顶部显示文本
  createCabinetText() {
    this.statefulCabinetCode.forEach((item, index) => {
      const cabinetName = item.cabinetName.replace("机柜_", "");
      const environmentalMonitor = this.environmentalMonitor.find(
        (item) => item.name == cabinetName
      );
      let wd: string, sd: string;
      if (environmentalMonitor) {
        wd = environmentalMonitor.wd;
        sd = environmentalMonitor.sd;
      } else {
        wd = "-";
        sd = "-";
      }

      const url =
        this.abnormalCabinetNames.indexOf(item.cabinetName) !== -1
          ? "/assets/three/images/room/abnormal.png"
          : "/assets/three/images/room/normal.png";

      const x = item.cabinetSize[0] + item.position[0];
      const y = item.cabinetSize[1] + 0.3;
      const z = item.cabinetSize[2] - 1;

      const cabinetHumidity = new DynamicTextSprite(
        this.textBoard,
        [
          `${cabinetName}`,
          `${"温度：" + wd + "℃"}`,
          `${"湿度：" + sd + "%rh"}`,
        ],
        [x, y, z],
        true,
        {
          backgroundImageUrl: url,
          textAlign: "left",
          fontSizes: [12, 12, 12],
          width: 110,
          height: 75,
          backgroundColor: "rgba(0,0,0,0)",
          paddingTop: 10,
          paddingLeft: 10,
          labelName: cabinetName,
          size: [0.6, 0.45, 0.1],
        }
      );
      this.cabinetTextList.push(cabinetHumidity);
    });
  }

  // 更新机柜顶部显示文本
  updateCabinetText(object: any) {
    if (!object || !object.name || this.cabinetTextList.length === 0) {
      console.warn("无法更新机柜文本，数据不完整或文本列表为空");
      return;
    }

    const cabinetText = this.cabinetTextList.find(
      (item) =>
        item &&
        item.label &&
        item.label.name &&
        object.name.includes(item.label.name)
    );

    if (!cabinetText) {
      console.warn(`找不到匹配的机柜文本: ${object.name}`);
      return;
    }

    try {
      cabinetText.updateContent(
        [
          `${cabinetText.label.name}`,
          `${"温度：" + object.wd + "℃"}`,
          `${"湿度：" + object.sd + "%rh"}`,
        ],
        this.abnormalCabinetNames.indexOf(cabinetText.label.name) !== -1
          ? "/assets/three/images/room/abnormal.png"
          : "/assets/three/images/room/normal.png"
      );
    } catch (error) {
      console.error("更新机柜文本时出错:", error);
    }
  }

  // 异常机柜名称
  abnormalCabinetNames: string[] = [];

  //  异常机柜名称筛选：根据当前的报警值判断那些机柜需要更新状态
  // TODO:或者是不轮询，在接收数据的时候处理判断
  filterAbnormalCabinetNames() {
    // 清空数组，导入新一轮办卡告警数据机柜
    this.abnormalCabinetNames = [];

    let arr: any = [];

    for (let name in this.alarmCard) {
      if (this.alarmCard.hasOwnProperty(name)) {
        let item = this.alarmCard[name];
        if (item.statusValue === config.fault) {
          // 如果满足条件，添加到结果数组中
          arr.push(item);
        }
      }
    }

    for (let i = 0; i < arr.length; i++) {
      const cardName = arr[i].id;
      const cabinetName = this.findCabinetName(cardName);

      if (
        cabinetName &&
        this.abnormalCabinetNames?.indexOf(cabinetName) == -1
      ) {
        this.abnormalCabinetNames.push(cabinetName);

        this.isCabinetMarkShow();
      }
    }

    this.cabinets.forEach((item: any) => {
      if (this.abnormalCabinetNames.includes(item.deviceName)) {
        item.status = config.fault;
      } else {
        item.status = config.normal;
      }
    });
  }

  findCabinetName(cardName: string) {
    if (this.globalDataStructure.boardCardMap[cardName]) {
      return this.globalDataStructure.boardCardMap[cardName].cabinetName;
    } else {
      return null;
    }
  }

  // 根据规则判断当前类型的机柜板卡是什么状态;
  getBankaStatus(name: string, status: number) {
    const regex = /\d(?!.*\d)/;
    const result = name.split("_")[0].replace(regex, "");
    return boardStatusMapping[result]
      ? boardStatusMapping[result][status] || null
      : null;
  }

  // 加载过度
  loadingAnimate() {
    const target = 100;
    const interval = setInterval(() => {
      // 每次增加 1
      this.percent += 10;

      // 检查是否达到了目标
      if (this.percent == target) {
        clearInterval(interval);
        this.sceneLoaded = true;
      }
    }, 200);
  }

  // 过滤当前机柜内板卡数据
  filterCurrentCabinetCard(currentCabinetCards: Set<string>) {
    let arr: any = [];

    currentCabinetCards.forEach((name) => {

      // 如果在推送报警列表中，就显示最新状态数据。
      if (this.alarmCard[name]) {
        let item = this.alarmCard[name];
        // 检查item.id是否在cabinetNames集合中
        arr.push(item);
      } else {
        // 不在状态列表中，设置为undefined
        arr.push({
          id: name,
          itemName: name,
          isError: undefined,
          itemValue: undefined,
          statusValue: null,
        });
      }
    });

    this.currentCabinetAlarmCards = arr;
    console.log("------111---------")
    console.log(this.currentCabinetAlarmCards)

    this.changeDetectorRef.markForCheck();
    this.changeDetectorRef.detectChanges();
  }

  executeFilterFunction(cabinet: string) {
    // 筛选该机柜报警板卡数据
    const allCard = this.globalDataStructure.boardCardMap;

    const currentCabinetCard = new Set(
      Object.keys(allCard).filter((key) => allCard[key].cabinetName == cabinet)
    );

    this.timer1 = setInterval(() => {
      if (this.currentSceneNumber == 2) {
        this.filterCurrentCabinetCard(currentCabinetCard);
      } else {
        clearInterval(this.timer1);
      }
    }, 500);
  }

  // 机柜异常标记
  cabinetAlarmMark() {
    // 清空告警组
    while (this.alarmGroup.children.length > 0) {
      this.alarmGroup.remove(this.alarmGroup.children[0]);
    }

    this.globalDataStructure.cabinets.forEach((item: ModelData) => {
      if (item.model) {
        const model = highLightTheModel(
          item.model,
          this.alarmGroup,
          item.position
        );
        model.visible = false;
        model.name = item.modelName;
      }
    });
  }

  isCabinetMarkShow() {
    // 报警机柜显示
    this.alarmGroup.children.forEach((node) => {
      if (
        this.abnormalCabinetNames.includes(node.name) &&
        node instanceof THREE.Mesh
      ) {
        node.visible = true;
      } else {
        node.visible = false;
      }
    });
  }

  // 视角切换
  viewingSwitch() {
    this.app.orbitControls.object.position.set(9, 1.27, -1.07);
    this.app.orbitControls.target.set(2.19, 1.27, -0.73);

    if (this.controls == this.threePerson) {
      // 切换到TourControls
      setTimeout(() => {
        this.threePerson.enabled = false;
        this.firstPerson.enabled = true;
        this.controls = this.firstPerson;
      }, 100);

      this.isTipShow = true;
      this.isFirstPerson = true;
      this.roof.position.y = 0;
      this.roof.visible = true;
    } else {
      // 切换到OrbitControls
      setTimeout(() => {
        this.firstPerson.enabled = false; // 禁用当前控制器
        this.threePerson.enabled = true;
        this.controls = this.threePerson;
      }, 100);
      this.isFirstPerson = false;
      this.roof.position.y = 2000;
      this.roof.visible = false;
      this.isTipShow = false;

      // 关闭所有已打开的柜门
      this.closeAllOpenedCabinets();
    }
  }

  // 关闭提示
  closeTip() {
    this.isTipShow = false;
  }

  // 灯显开关
  lampDisplay() {
    setTimeout(() => {
      if (this.switchLight) {
        const userData = this.layerTwoHiddenModel.userData as ModelUserData;

        const currentCardData = this.alarmCard[userData.code];

        if (currentCardData) {
          const lightGroup = findMeshByLightName(
            this.layerTwoCloneGroup,
            "Deng"
          );

          if (lightGroup) {
            lightGroup.visible = true;
          }

          this.updateCurrentDeviceLampDisplayData(
            JSON.parse(currentCardData.itemValue)
          );
        }
      }
    });
  }

  // 添加关闭所有已打开柜门的方法
  closeAllOpenedCabinets() {
    // 将所有打开的柜门关闭
    this.openedCabinets.forEach((cabinetName) => {
      this.closeTheDoor(cabinetName, this.modelGroup);
    });
    // 清空已打开柜门集合
    this.openedCabinets.clear();
  }

  // 关闭有状态的机柜门
  closeTheDoor(modelCode: string, group: THREE.Object3D) {
    const device = this.deviceStatus.find(
      (item) => item.deviceName == modelCode
    );
    group.traverse((node) => {
      const userData = node.userData as ModelUserData;
      if (userData.name == modelCode && device) {
        let defaultStateSettings = device.modelInfo.defaultStateSettings
        defaultStateSettings.map((item: any) => {
          if (item.aspectName == config.switch) {
            item.stateValue = config.OFF
          }
        })
        console.log('defaultStateSettings',defaultStateSettings);
        
        applyNormalDefaultStateSetting(node, device?.stateAspects, defaultStateSettings);
      }
    });
  }
  // 开启有状态的柜门
  openTheDoor(modelCode: string, group: THREE.Object3D) {
    const device = this.deviceStatus.find(
      (item) => item.deviceName == modelCode
    );

    group.traverse((node) => {
      const userData = node.userData as ModelUserData;
      if (userData.name == modelCode && device) {

        let defaultStateSettings = device.modelInfo.defaultStateSettings
        defaultStateSettings.map((item: any) => {
          if (item.aspectName == config.switch) {
            item.stateValue = config.ON
          }
        })
        applyNormalDefaultStateSetting(node, device?.stateAspects, defaultStateSettings);
      }
    });
  }

  // 收回板卡
  takeBackCard() {
    const id = this.currentModel?.id;
    if (id && this.initialCardPosition[id]) {
      if (this.currentModel) this.resetModelPosition(this.currentModel);
    }
    // 关闭弹窗
    this.isCardShow = false;
    // 删除包围线框
    if (this.boardBoundingBoxMesh) {
      this.wireFrameGroup.remove(this.boardBoundingBoxMesh);
    }
  }

  // 板卡回到初始位置-----------------------------------------------------------
  resetModelPosition(model: THREE.Object3D) {
    const id = this.currentModel?.id;
    if (id && this.initialCardPosition[id]) {
      const position = this.initialCardPosition[id];
      gsap.to(model.position, {
        x: position.x,
        y: position.y,
        z: position.z,
        duration: 0.5,
      });
    }
  }

  // 窗口变化监听
  @HostListener("window:resize", ["$event"])
  onWindowResize(event: Event) {
    this.app.onWindowResize();
  }

  // 键盘事件监听
  @HostListener("window:keydown", ["$event"])
  handleKeyboardEvent(event: KeyboardEvent) {
    // 只在第一人称视角下处理 F 键按下事件
    if (
      this.isFirstPerson &&
      event.key.toLowerCase() === "f" &&
      this.currentHoveredCabinet
    ) {
      this.toggleCabinetDoor(this.currentHoveredCabinet);
    }
  }

  animate() {
    this.lastRaf = requestAnimationFrame(() => {
      this.animate();
    });

    // if (this.sceneLoaded == false) return;

    // 保持弹窗与模型位置同步
    this.positions = worldToScreen(
      this.app.camera,
      this.currentSelModelPosition,
      this.app.renderer.domElement.clientWidth,
      this.app.renderer.domElement.clientHeight
    );

    if (this.isCardShow) this.refreshCardModalPos();
    if (this.isNameShown) this.refreshModalNamePos();

    this.render();
    if (this.controls) this.controls.update();
    if (this.controls == this.firstPerson) {
      this.app.camera.position.y = 1.5;
    }
  }

  // 渲染场景
  render() {
    this.app.render();
    this.app.renderer.clearDepth();
    this.app.renderer.render(this.scene2, this.app.camera);
    this.app.renderer.clearDepth();
    this.app.renderer.render(this.scene3, this.app.camera);
  }

  // 组件卸载
  ngOnDestroy() {
    // return
    if (this.app) {
      this.app.dispose();
      cancelAnimationFrame(this.lastRaf);
      this.container.removeChild(this.app.renderer.domElement);
    }
    if (this.timer1) clearInterval(this.timer1);
    if (this.timer2) clearInterval(this.timer2);
    if (this.socketClient) this.socketClient.unsubscribe();
    if (this.crrcWebsocketService) this.crrcWebsocketService.closeWebsocket();
  }
}

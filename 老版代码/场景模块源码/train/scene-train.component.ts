import {
  Component,
  OnInit,
  OnDestroy,
  AfterViewInit,
  Renderer2,
  HostListener,
  ChangeDetectorRef,
  ViewChild,
} from "@angular/core";

import { ActivatedRoute, Router, NavigationExtras } from "@angular/router";

import * as THREE from "three";
import App from "../scripts/three/App";

import {
  findModelRootNode,
  restoreOriginalColors,
  modifyBoundingBoxColor,
  getCameraPositionAndDirection,
  readDeviceStatus,
  idToName,
  addSceneLight,
  cloneObject,
  loadModel2,
  applyQuaternionRotation,
  positionTransition,
  applyModelTextState,
  modifyCacheState,
  isCache,
} from "../scripts/three/utils/index";

import { startSimPositioning } from "../scripts/three/positioning";
import { keyBy, cloneDeep } from "lodash-es";

import { NzMessageService } from "ng-zorro-antd/message";

import { StateAspect, ChildPanel, ModelUserData, ModelInfo } from "./types";

import { CrrcWebsocketService } from "@shared/services/http-services/crrc-websocket.service";
import {
  SceneJson,
  ModelData,
  BoardCardMap,
} from "../scripts/three/utils/type";

import gsap from "gsap";
import { ParentNode } from "../room/types";
import { boundingCalculator } from "../scripts/three/utils/BoundingCalculator";
import TourControls from "../scripts/three/TourControls";
import MileConverter from "../scripts/three/MileConverter";

import { MonitoringService } from "../../services/monitoring.service";
import { CrrcUser } from "@shared/models/crrc-user";
import { HtGraph } from "@shared/services/ht-services/htGraph.service";
import { MonitoringSidebarRightComponent } from "../component/sidebar-right/sidebar-right.component";

import { MonitoringDMIIComponent } from "../../vobc/dmi/dmi_i.component";
import { ModalHelper } from "@delon/theme";
import { AlarmItemComponent } from "../../../..//layout/default/header/components/warning/alarm-item.component";

import { config } from "./config";

const box3 = new THREE.Box3();
const geometry = new THREE.BoxGeometry();

type PosSegment = {
  code: string;
  start: [number, number, number];
  end: [number, number, number];
  actualLength: number;
  isBesideStation?: boolean;
  stationOffset?: number;
};

@Component({
  selector: "app-scene-train",
  templateUrl: "./scene-train.component.html",
  styleUrls: ["./scene-train.component.scss"],
})
export class MonitoringSceneTrainComponent
  implements AfterViewInit, OnInit, OnDestroy {
  @ViewChild("monitoringDMIIComponent") dialogComp: MonitoringDMIIComponent;
  @ViewChild(MonitoringSidebarRightComponent)
  sidebarRightComponent: MonitoringSidebarRightComponent;
  private crrcWebsocketService: CrrcWebsocketService;

  app!: App;
  timer: any = null;
  timer1: any = null;
  timer2: any = null;
  mileConverter: any = null;
  alarmCard: { id: string; statusValue: string; isError: boolean,itemName:string }[] = [];
  currentCabinetAlarmCard: {
    id: string;
    statusValue: string;
    isError: boolean;
    itemName:string
  }[] = [];
  checkModel: any = [];
  currentPage: number = 1;
  lineId = "";
  showDialog = false;
  themeId = "";
  trainId = "";
  lastRaf = -1;
  pageLevel = 0;
  isAlarmDetailShow: boolean = false;
  private socketClient: any;
  lineCode: string = "";
  topicCode: string = "";
  currentSection = "";
  themeCode = "";
  popHeader: string = "";
  popTopicCode: string = "";
  cardAlarmItems: any = {};
  container!: HTMLElement;
  // DMIStateAspects: StateAspect[] = [];
  trainPositionData = {};
  modelNameArray: { id: string; name: string }[] = [];

  initialCardPosition: {
    [groupId: string]: {
      position: THREE.Vector3;
    };
  } = {}; // 每个板卡初始位置

  boardCardBox: {
    [name: string]: {
      model: THREE.Mesh;
    };
  } = {}; // 报警板卡

  globalDataStructure = {
    cabinets: [] as ModelData[],
    boardCardMap: {} as BoardCardMap,
  }; // 全局数据结构

  device: {
    name: string;
    stateAspects: StateAspect[];
  }[] = []; // 模型状态数据

  loadFailureModelMap: { [modelId: string]: string } = {}; // 加载失败模型映射

  currentSelModelPosition = new THREE.Vector3(); // 当前选中模型位置
  boardBoundingBoxMesh: THREE.Object3D | undefined;

  mouse = new THREE.Vector2();
  raycaster = new THREE.Raycaster(); // 光线投射器

  modelGroup: THREE.Group = new THREE.Group(); // 模型组
  boardCardGroup: THREE.Group = new THREE.Group(); // 板卡组
  modelPosition: [number, number, number] = [0, 0, 0];
  selectedButton: string = config.left;

  scene2 = new THREE.Scene(); // 第二个scene
  scene3 = new THREE.Scene(); // 第三个scene
  currentSceneNumber: number = 1; // 当前scene层级

  layerOneHiddenModel: THREE.Object3D | undefined; // 第一层被隐藏模型
  layerTwoHiddenModel: THREE.Object3D | undefined; // 第二层被隐藏模型
  layerOneCloneGroup: THREE.Object3D | undefined; // 第一层被复制模型
  layerTwoCloneGroup: THREE.Object3D | undefined; // 第二层被复制模型

  mask1: THREE.Mesh | undefined; //一层级遮罩蒙版
  mask2: THREE.Mesh | undefined; //二层级遮罩蒙版

  mouseDownPosition = { x: 0, y: 0 };
  box: THREE.Box3 = new THREE.Box3();
  mousePosition = new THREE.Vector2();

  parentNodeData = {
    parentNode: [] as ParentNode[],
  }; // 全局数据结构

  stationCenter: {
    center: [number, number, number];
    name: string;
    modelGroup: THREE.Object3D;
  }[] = []; // 车站场景包围盒中心点

  // 板卡弹出前位置
  BoardHiddenPosition: THREE.Vector3 = new THREE.Vector3();
  sceneLoaded = false;
  isNameShown = false; // 模型名称弹窗显隐
  isCardShow: boolean = false; // 板卡弹窗
  percent: number = 0; // 加载进度

  firstPerson!: TourControls;

  dmiStation: any = {
  };

  frontSpeed = {
    speed: "",
    NextStation: "",
    Destination: "",
    serviceNum: "",
    TrainNum: "",
  }; // 前端速度
  rearSpeed = {
    speed: "",
    NextStation: "",
    Destination: "",
    serviceNum: "",
    TrainNum: "",
  }; // 后端速度

  currentTrainPos = { x: 0, y: 0, z: 0 };
  trainModel: any;
  itemPoint: any = ["#00AF50", "#FD0000", "#A9A9AA"];
  statusEndList1 = [
    {
      name: "红网",
      status: "",
      id: "RED_I",
      isError: false,
    },
    {
      name: "蓝网",
      status: "",
      id: "BLUE_I",
      isError: false,
    },
    {
      name: "ZC1",
      status: "",
      id: "ZC1_I",
      isError: false,
    },
    {
      name: "ZC2",
      status: "",
      id: "ZC2_I",
      isError: false,
    },
    {
      name: "CI通信",
      status: "0",
      id: "CI_I",
      isError: false,
    },
  ];
  statusEndList2 = [
    {
      name: "ATP实施紧急制动",
      status: "",
      id: "ATPEB_I",
      isError: false,
    },
    {
      name: "列车位置丢失",
      status: "",
      id: "LOCATIONLOST_I",
      isError: false,
    },
    {
      name: "列车牵引切断",
      status: "",
      id: "CUTOFF_I",
      isError: false,
    },
  ];
  statusEndList3 = [
    {
      name: "TAU1",
      status: "",
      id: "TAU_I",
      isError: false,
    },
    {
      name: "ATP",
      status: "",
      id: "ATP_I",
      isError: false,
    },
    {
      name: "ATO",
      status: "",
      id: "ATO_I",
      isError: false,
    },
    {
      name: "BTM",
      status: "",
      id: "BTM_I",
      isError: false,
    },
  ];
  statusStartList1 = [
    {
      name: "红网",
      status: "",
      id: "RED_II",
      isError: false,
    },
    {
      name: "蓝网",
      status: "",
      id: "BLUE_II",
      isError: false,
    },
    {
      name: "ZC1",
      status: "",
      id: "ZC1_II",
      isError: false,
    },
    {
      name: "ZC2",
      status: "",
      id: "ZC2_II",
      isError: false,
    },
    {
      name: "CI通信",
      status: "",
      id: "CI_II",
      isError: false,
    },
  ];
  statusStartList2 = [
    {
      name: "ATP实施紧急制动",
      status: "",
      id: "ATPEB_II",
      isError: false,
    },
    {
      name: "列车位置丢失",
      status: "",
      id: "LOCATIONLOST_II",
      isError: false,
    },
    {
      name: "列车牵引切断",
      status: "",
      id: "CUTOFF_II",
      isError: false,
    },
  ];
  statusStartList3 = [
    {
      name: "TAU",
      status: "",
      id: "TAU_II",
      isError: false,
    },
    {
      name: "ATP",
      status: "",
      id: "ATP_II",
      isError: false,
    },
    {
      name: "ATO",
      status: "",
      id: "ATO_II",
      isError: false,
    },
    {
      name: "BTM",
      status: "",
      id: "BTM_II",
      isError: false,
    },
  ];

  // 用于保存每个数组的初始副本
  private initialStatusLists: any = {};

  // 下拉组件数据---------------------------------------------------------------
  trainList: any = [];
  selectedValue: {
    label: string;
    value: string;
    lineId: string;
    trainId: string;
    trainName: string;
    trainCode: string;
  } | null = {
      label: "",
      value: "",
      lineId: "",
      trainId: "",
      trainName: "",
      trainCode: "",
    };
  selectValue: string = "";

  // 路由参数
  navigationExtras: NavigationExtras = {
    queryParams: {
      stationId: "lucy",
    },
  };
  segmentCodeMap: any; // 区段数据
  selectedBtn: number = 1;
  selectIndex: number = -1;
  selectIndex2: number = -1;
  selectIndex3: number = -1;

  // 各类设备相对于当前列车的位置和聚焦时相机的
  btnList1: any = [
    {
      name: "ATC柜",
      position: [12.227, 0.199, -0.5],
      rotation: [-0.576, 3.1, 0],
    },
  ];
  btnList2: any = [
    {
      name: "ATC柜",
      position: [-12.225, 0.188, 0.5],
      rotation: [-0.578, -0.03, 0],
    },
  ];
  btnList3: any = [
    {
      name: "雷达",
      position: [23.5, -2, 2.2],
      rotation: [0, 6.296, 0],
    },
    {
      name: "速度传感器",
      position: [29.6043, -2, 2],
      rotation: [-0.15, 6.289, 0],
    },
    {
      name: "中继器",
      position: [-9.68, 0, 0.45],
      rotation: [-0.1, 2.13, 0],
    },
  ];

  // 告警列表-------------------------------------------------------------------
  alarms: any = [];
  private user: CrrcUser;

  constructor(
    public router: Router,
    private ngModal: ModalHelper,
    private htGraphService: HtGraph,
    private message: NzMessageService,
    private service: MonitoringService,
    public activatedRoute: ActivatedRoute,
    private changeDetectorRef: ChangeDetectorRef
  ) {
    this.htGraphService = new HtGraph();
    this.user = CrrcUser.shareInstance(CrrcUser);
    const line = this.user.findLineByCode(this.user.currentLine);
    this.lineCode = line.lineCode;
    this.initDeviceData();
    this.crrcWebsocketService = new CrrcWebsocketService();
    this.currentSection = this.user.currentSection;
  }

  //增量数据订阅
  initStompService() {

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
      const res = JSON.parse(data.data);

      const itemId = res.itemId.split("-")[1];

      const port = itemId.split("_")[1];

      // 判断是板卡状态数据还是DMI屏数据
      if (this.boardCardBox[itemId]) {

        this.updateAlarmCard(res, itemId);
      } else {
        const attribute = itemId.split("_");
        const itemName = attribute[1]
        const deviceList =
          attribute[0] == "I" ? this.frontSpeed : this.rearSpeed;
        this.updateStationDmi(res, itemName, deviceList);
      }

      // 两端设备数据
      if (port) {
        this.updateStatusList(port, res, itemId);
      }
    } catch (error) {
      console.error(error);
    }
  }

  updateAlarmCard(res: any, itemId: string) {
    const idx = this.alarmCard.findIndex((item) => item.id == itemId);
    const status = [config.normal, config.fault, "", ""];
    const number = parseInt(res.itemValue);

    if (idx !== -1) {
      this.alarmCard[idx] = {
        id: itemId,
        statusValue: status[number],
        isError: res.isError,
        itemName:res.itemName
      };
      modifyBoundingBoxColor(
        [{ id: itemId, statusValue: status[number], isError: res.isError }],
        this.boardCardBox
      );
    } else {
      this.alarmCard.push({
        id: itemId,
        statusValue: status[number],
        isError: res.isError,
        itemName:res.itemName
      });
    }
  }

  updateStationDmi(res: any, itemId: string, deviceList: any) {
    switch (itemId) {
      case config.stationDmi.nextStation:
        deviceList.NextStation = res.itemValue;
        break;
      case config.stationDmi.destination:
        deviceList.Destination = res.itemValue;
        break;
      case config.stationDmi.trainNum:
        deviceList.TrainNum = res.itemValue;
        break;
      case config.stationDmi.speed:
        const itemValue = JSON.parse(res.itemValue);
        if (itemValue) {
          deviceList.speed = itemValue.value;
        }
        break;
      case config.stationDmi.serviceNum:
        deviceList.serviceNum = res.itemValue;
        break;
    }
  }

  updateStatusList(port: string, res: any, itemId: string) {
    const lists = {
      I: [this.statusEndList1, this.statusEndList2, this.statusEndList3],
      II: [this.statusStartList1, this.statusStartList2, this.statusStartList3],
    };

    const list = lists[port];
    let idx = -1;

    if (list) {
      for (const lst of list) {
        idx = lst.findIndex((item) => item.id == itemId);
        if (idx !== -1) {
          lst[idx].status = res.itemValue;
          lst[idx].isError = res.isError;
          break;
        }
      }

    }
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
    }, 360);
  }

  // 生命周期-------------------------------------------------------------------
  ngOnInit(): void {

    this.getSegmentData();

    this.initMileConverter();

    this.getAllStationData();

    if (!isCache.station) {
      this.loadingAnimate();
    } else {
      this.sceneLoaded = true;
    }
  }

  async ngAfterViewInit() {
    this.initThree();
    this.pageLevel = 0;
    await this.getTrainList();
  }

  // 初始化公里标转换
  async initMileConverter() {
    const lineCode = this.lineCode.toLowerCase();
    let miles = await this.fetchSceneData(
      `/3d/scenes/imss-${lineCode}/公里标数据/miles.json`
    );

    this.mileConverter = new MileConverter(miles);
    let mileToX = this.mileConverter.mileToX(1523);
    this.currentTrainPos.x = mileToX;
  }

  // 保存初始化设备数据
  initDeviceData() {
    // 在组件初始化时保存每个数组的副本
    this.initialStatusLists["statusEndList1"] = cloneDeep(this.statusEndList1)
    this.initialStatusLists["statusEndList2"] = cloneDeep(this.statusEndList2);
    this.initialStatusLists["statusEndList3"] = cloneDeep(this.statusEndList3);
    this.initialStatusLists["statusStartList1"] = cloneDeep(this.statusStartList1);
    this.initialStatusLists["statusStartList2"] = cloneDeep(this.statusStartList2);
    this.initialStatusLists["statusStartList3"] = cloneDeep(this.statusStartList3);
  }

  // 重置数组的方法
  resetAllStatusLists() {
    // 获取initialStatusLists的所有键（数组名）
    const keys = Object.keys(this.initialStatusLists);

    keys.forEach(key => {
      // 确保当前属性是一个数组且在当前组件实例中存在同名变量
      if (Array.isArray(this.initialStatusLists[key]) && this.hasOwnProperty(key)) {
        // 重置当前数组
        this[key] = cloneDeep(this.initialStatusLists[key]);
      }
    });
  }

  // 加载场景数据---------------------------------------------------------------
  async requestSceneData(item: any) {
    try {
      const data: SceneJson = await this.fetchSceneData(item.jsonPath);

      const stationGroup = new THREE.Group();
      stationGroup.name = data.name;
      this.modelGroup.add(stationGroup);

      // 按照每个车站进行分组
      this.stationCenter.push({
        center: data.boundingBox.center,
        name: data.name,
        modelGroup: stationGroup,
      });

      for await (const model of data.models) {
        let modelName;
        if (model.modelId == config.modelName.group) {
          modelName = config.modelName.group;
        } else {
          modelName = idToName(model.modelId, this.modelNameArray);
        }

        if (!modelName) {
          this.loadFailureModelMap[model.modelId] = model.name;
          continue;
        }
        if (model.visible === undefined) {
          model.visible = true;
        }
        const nodeLevel1 = await loadModel2(
          modelName,
          model.name,
          model.code,
          stationGroup,
          model.position,
          model.rotation,
          model.scale,
          model.visible
        );

        if (item.name == config.trainScene) {
          this.getVehicleSceneParentNode(modelName, nodeLevel1, model);
        }

        if (model.children.length > 0) {
          this.childLevelLoading(
            model.children,
            nodeLevel1,
            nodeLevel1.userData[config.code]
          );
        }
      }
      // 有未加载出的模型提示
      if (Object.keys(this.loadFailureModelMap).length > 0) {
        const message = Object.values(this.loadFailureModelMap).join(", ");
        console.warn(message + "模型加载失败");
      }
    } catch (error) {
      console.error(error);
    }
  }

  // 递归加载子节点
  async childLevelLoading(
    parentNodeChildren: ModelInfo[],
    parentNode: THREE.Object3D,
    parentName: string
  ) {
    for await (const childModel of parentNodeChildren) {
      let childName: string;
      if (childModel.modelId == config.modelName.group) {
        childName = config.modelName.group;
      } else {
        childName = idToName(childModel.modelId, this.modelNameArray);
      }

      if (!childName) {
        this.loadFailureModelMap[childModel.modelId] = childModel.name;
        continue; // childName不存在，跳过当前循环。
      }
      if (childModel.visible === undefined) {
        childModel.visible = true;
      }

      const childrenModel1 = await loadModel2(
        childName,
        childModel.name,
        childModel.code,
        parentNode,
        childModel.position,
        childModel.rotation,
        childModel.scale,
        childModel.visible,
        parentName
      );

      this.createCardBox(childModel, childrenModel1);

      // 车站顶部物件
      if (childModel.name == config.modelName.stationRoof) {
        childrenModel1.visible = true;
      }
      childrenModel1.userData.name = childModel.name;
      // 将模型数据添加到全局数据结构中
      box3.setFromObject(childrenModel1);
      const distance = new THREE.Vector3();
      box3.getCenter(distance);
      const center = distance.sub(childrenModel1.position);

      const modelData = {
        modelName: childModel.name,
        code: childModel.code,
        position: childModel.position,
        rotation: childModel.rotation,
        center: center,
        model: childrenModel1,
        children: [],
      };

      if (childModel.name.includes(config.cabinet)) {
        this.globalDataStructure.cabinets.push(modelData);
      }
      if (parentName.includes(config.cabinet)) {
        const index = this.globalDataStructure.cabinets.findIndex(
          (item) => item.modelName == parentName
        );
        this.globalDataStructure.cabinets[index].children[childrenModel1.id] = {
          code: childModel.code,
          position: childModel.position,
          rotation: childModel.rotation,
        };
      }
      const userData = childrenModel1.userData as ModelUserData;

      if (userData.code) {
        this.globalDataStructure.boardCardMap[userData.code] = {
          model: childrenModel1,
          cabinetName: userData.parentCode,
        };
      }
      if (childrenModel1.userData[config.name] === config.collision) {
        // 创建 firstPerson
        this.firstPerson = new TourControls(
          this.app.scene,
          this.app.camera,
          this.app.renderer.domElement,
          [childrenModel1],
          {
            cameraHeight: 4,
            // interval: 0,
          }
        );
        this.firstPerson.enabled = true;
      }

      if (childModel.children.length > 0) {
        this.childLevelLoading(
          childModel.children,
          childrenModel1,
          childrenModel1.userData[config.name]
        );
      }
    }
  }

  // 创建提示消息
  createTipsMessage(type: string, message: string): void {
    this.message.create(type, `${message}`);
  }

  // 获取场景数据
  async fetchSceneData(item: string): Promise<any> {
    const resp = await fetch(item);
    return resp.json();
  }

  async getSegmentData() {
    const lineCode = this.lineCode.toLowerCase();

    const segmentData = await this.fetchSceneData(
      `/3d/scenes/imss-${lineCode}/区段数据/正线.json`
    );

    this.segmentCodeMap = keyBy(segmentData, "code");
  }

  // 切换当前列车
  switchScene(value: any) {
    this.selectedValue = this.trainList.find((item: any) => {
      return item.label === this.selectValue;
    });

    this.alarmCard.forEach((item) => {
      item.statusValue = null;
    });

    if (this.socketClient) {
      this.socketClient.unsubscribe();
      this.socketClient = undefined;
    }

    if (this.crrcWebsocketService) {
      this.crrcWebsocketService.closeWebsocket();
    }

    this.crrcWebsocketService.closeMessage.subscribe(() => {
      console.log("=====websoket 关闭后回调========")
      /**
       * TODO:这里会执行多次，如果在这里执行代码会崩溃掉。
      */
    })

    this.resetAllStatusLists()

    modifyBoundingBoxColor(this.alarmCard, this.boardCardBox);
    this.trainId = this.selectedValue.trainId;
    this.topicCode = `${this.lineCode}_VOBC_${this.selectedValue.trainCode}_M1`;
    this.currentPage = 1;
    // 更新报警数据
    this.getAlarmListData();
    this.getTrainDeviceData();
    this.getTrainDatas();

    setTimeout(() => {
      this.initStompService();
    }, 1000)
  }

  // 获取车载场景父节点
  getVehicleSceneParentNode(
    modelName: string,
    parentNode: THREE.Object3D,
    model: ModelInfo
  ) {
    // 获取列车模型
    if (modelName === config.modelName.trainName) {
      this.trainModel = parentNode;
      let p = this.trainModel.position;
      this.trainModel.position.set(this.currentTrainPos.x, 0, p.z);
      this.currentTrainPos.y = 4;
      this.currentTrainPos.z = p.z;
      this.setCameraPosition();
    }

    // 将模型数据添加到全局数据结构中
    const nodeLevel1Clone = parentNode.clone();

    nodeLevel1Clone.position.setLength(0);
    nodeLevel1Clone.rotation.set(0, 0, 0, "XYZ");
    this.box.setFromObject(nodeLevel1Clone);
    const distance = new THREE.Vector3();
    this.box.getCenter(distance);
    const center = distance.sub(nodeLevel1Clone.position);

    const modelData = {
      modelName: modelName,
      code: model.code,
      position: model.position,
      rotation: model.rotation,
      center: center,
    };

    this.parentNodeData.parentNode.push(modelData);

    // 初始化界面右侧点击面板数据
  }

  // 初始化场景-----------------------------------------------------------------
  async initThree() {
    const container = document.getElementById("czcontainer");
    this.container = container!;
    this.app = new App(container!);
    addSceneLight(this.app.scene, 2, 3);
    this.app.orbitControls.maxDistance = 100;
    this.app.viewingAngleControl();
    this.app.addBackground("pureSky", true);
    this.app.orbitControls.enabled = false;

    // 模型组
    this.app.scene.add(this.modelGroup);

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

    // 禁用鼠标右键默认事件
    this.app.renderer.domElement.addEventListener(
      "contextmenu",
      function (event) {
        event.preventDefault();
      }
    );

    // 增加蒙层
    const geometry = new THREE.PlaneGeometry(40, 40);
    const material = new THREE.MeshBasicMaterial({
      color: 0x000000,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.5,
    });

    this.mask1 = new THREE.Mesh(geometry, material);
    this.mask2 = new THREE.Mesh(geometry, material);

    this.animate();
  }

  // 获取所有站点数据
  // 获取所有站点数据
  async getAllStationData() {
    const stationInfos = [];
    this.service
      .queryStationList({ lineId: this.lineId, stationTypes: ["JZZ", "PTZ"] })
      .subscribe((data) => {
        data.forEach((item: any) => {
          const name = item.stationName.replace("站", "");
          stationInfos.push({
            name: name,
            jsonPath: item.jsonPath,
          });
        });

        this.loadSceneData(stationInfos);
      });
  }

  // 获取列车下拉数据
  async getTrainList() {
    await this.service.queryTrainByLine(this.lineCode).subscribe(
      (data) => {
        data.map((item: any) => {
          this.trainList.push({
            label: item.trainCode,
            value: item.trainCode,
            lineId: item.lineId,
            trainId: item.id,
            trainName: item.trainName,
            trainCode: item.trainCode,
          });
        });
        // 默认选中2维传入列车
        let code = this.activatedRoute.snapshot.queryParams.code;

        if (code) {
          this.selectedValue = this.trainList.find((item: any) => {
            return item.label === code;
          });
          this.trainId = this.selectedValue.trainId;
          this.lineId = this.selectedValue.lineId;
        } else {
          this.selectedValue = this.trainList[0];
        }
      },
      (error: any) => { },
      () => {
        this.getAlarmListData();
        this.timer1 = setInterval(() => {
          this.getAlarmListData();
        }, 5000);
        this.themeCode = `${this.lineCode}_VOBC_${this.selectedValue.trainCode}_M1`;
        let topic = this.user.getTopicInfo(this.themeCode);
        this.themeId = topic.id;
        this.topicCode = this.themeCode;
        this.getTrainDeviceData();
        this.initStompService();
      }
    );
  }

  async loadSceneData(
    arr: {
      name: string;
      jsonPath: string;
    }[]
  ) {
    // 获取id映射模型表

    this.modelNameArray = await this.fetchSceneData("/3d/models/_list.json");

    const sceneList = arr.filter((object: any) => {
      return object.jsonPath !== null && object.jsonPath !== "";
    });

    const lineCode = this.lineCode.toLowerCase();
    const trainSceneData = {
      name: config.trainScene,
      jsonPath: `/3d/scenes/imss-${lineCode}/车载场景/车载场景.json`,
    };

    await this.requestSceneData(trainSceneData);

    for await (const item of sceneList) {
      await this.requestSceneData(item)

    }
    modifyCacheState('station')
    // 所有场景加载完成后执行
    this.dynamicDisplayModel();
    setTimeout(() => {
      modifyBoundingBoxColor(this.alarmCard, this.boardCardBox);
    }, 5000);

    // 增加鼠标Move事件
    this.app.renderer.domElement.addEventListener(
      "pointermove",
      this.onPointerMoveBind
    );
    this.getTrainDatas();

  }

  // 获取报警列表数据
  getAlarmListData() {
    this.service
      .QueryMonitorAlarmData({
        pageNo: this.currentPage - 1,
        pageSize: 10,
        query: {
          systemSignalCodes: ["VOBC"],
          lineId: this.selectedValue.lineId,
          trainId: this.selectedValue.trainId,
        },
      })
      .subscribe((data) => {
        this.alarms = data.content.map((item) => {
          let { monitorEqupCode, alarmOccurTime, ...other } = item;
          return {
            monitorEqupCode: item.monitorEqupCode || "-",
            data: item.alarmOccurTime.split(" ")[0] || "-",
            time: item.alarmOccurTime.split(" ")[1] || "-",
            ...other,
          };
        });
        this.changeDetectorRef.markForCheck();
        this.changeDetectorRef.detectChanges();
      });
  }

  // 获取车站设备数据列表
  getTrainDeviceData() {
    this.service
      .queryAllDataGrip(
        `${this.lineCode}_VOBC_${this.selectedValue.trainCode}_M1`,
        this.lineCode
      )
      .subscribe((data) => {
        data.forEach((item) => {
          const itemId = item.itemId.split("-")[1];
          const port = itemId.split("_")[1];
          if (item.itemName.includes(config.board)) {
            this.updateAlarmCard(item, itemId);
          } else if (itemId in config.stationDmi) {
            const attribute = itemId.split("_");
            const itemName = attribute[1];
            const deviceList =
              attribute[0] == "I" ? this.frontSpeed : this.rearSpeed;
            if (itemName && deviceList)
              this.updateStationDmi(item, itemName, deviceList);
          }
          else {
            this.updateStatusList(port, item, itemId);
          }
        });
      });
  }

  getTrainDatas() {
    this.service
      .getTrainDatas({ lineId: this.lineId })
      .subscribe((data: any) => {
        for (let t in data) {
          const trainPos = data[t].reduce((result, item) => {
            result[item.pointCode] = item.jumpValue;
            return result;
          }, {});

          if (trainPos.WZLXYXBSW == "1" && trainPos.WLQDMC) {
            this.trainPositionData[t] = {
              segmentCode: trainPos.WLQDMC + "A",
              offset: trainPos.LJFQWZPY,
            };
          } else if (
            (trainPos.WZLXYXBSW == "2" || trainPos.WZLXYXBSW == "3") &&
            trainPos.LJFQ
          ) {
            this.trainPositionData[t] = {
              segmentCode: trainPos.LJFQ,
              offset: trainPos.LJFQWZPY,
            };
          }
        }

        let trainData = null;
        for (let t in this.trainPositionData) {
          const name = t.replace(config.Train, "T");
          if (name == this.selectedValue.value) {
            trainData = this.trainPositionData[t];
          }
        }

        if (trainData) {
          if (this.segmentCodeMap[trainData.segmentCode]) {
            // 执行列车定位
            startSimPositioning(
              this.trainModel,
              trainData,
              this.segmentCodeMap
            );
            setTimeout(() => {
              let p = this.trainModel.position;
              this.app.camera.position.set(p.x + 33.5, 4, p.z);
              this.app.camera.rotation.set(0, -1.538, 0);
              this.currentTrainPos = { x: p.x, y: 4, z: p.z };
              this.dynamicDisplayModel();
            });
          } else {
            this.message.warning("该列车不在当前区段内");
          }
        } else {
          this.message.warning("未查询到该列车位置数据");
        }
      });
  }

  // 获取所有列车位置

  // 返回二维
  toTwoDimension() {
    this.router.navigate(["/monitoring/vobcdetail"], {
      queryParams: {
        code: `${this.lineCode}_VOBC_${this.selectedValue.value}_M1`,
        allCode: `${this.lineCode}VOBCALL`,
        trainCode: this.selectedValue.value,
      },
    });
  }

  // 回到初始视角
  setCameraPosition() {
    if (this.firstPerson) {
      this.firstPerson.cameraHeight = 4;
    }
    gsap.to(this.app.camera.position, {
      x: this.currentTrainPos.x + 33.5,
      y: this.currentTrainPos.y,
      z: this.currentTrainPos.z,
      duration: 0,
    });
    gsap.to(this.app.camera.rotation, {
      x: 0,
      y: -1.538,
      z: 0,
      duration: 0,
      onComplete: () => {
        this.dynamicDisplayModel();
      },
    });
    this.selectedBtn = 1;
    this.dmiStation = this.selectedBtn == 1 ? this.frontSpeed : this.rearSpeed
  }

  // 动态显示模型
  dynamicDisplayModel() {
    this.calculateDistance();

    this.stationCenter.forEach((node, index) => {
      if (index < 2) {
        node.modelGroup.visible = true;
      } else if (node.name == config.trainScene) {
        node.modelGroup.visible = true;
      } else {
        node.modelGroup.visible = false;
      }
    });
  }

  // 计算两点距离
  calculateDistance() {
    this.stationCenter.sort((a, b) => {
      const distanceA = Math.abs(a.center[0] - this.app.camera.position.x);
      const distanceB = Math.abs(b.center[0] - this.app.camera.position.x);
      return distanceA - distanceB;
    });
  }

  accumulatedDeltaY = 0;
  hasMoved = false;
  mouseDown = false;
  rightMouseDown = false;

  layerOneCloneGroupWorldPos = new THREE.Vector3();

  // 场景2模型弹出
  sceneTwoModelPop(model: THREE.Object3D, modelPosition: THREE.Vector3) {
    const modelClone = cloneObject(model, false);

    modelClone.position.setLength(0);
    modelClone.rotation.set(0, 0, 0, "XYZ");
    modelClone.scale.set(1, 1, 1);

    // 使用box3计算模型包围盒
    box3.setFromObject(modelClone);
    const center = new THREE.Vector3();
    box3.getCenter(center);

    // 复制模型 的位置给 group
    const group = new THREE.Group();
    group.position.copy(model.position);
    group.add(modelClone);

    // 应用包围盒中心向量到 复制模型 和 group 上，使旋转中心移动到包围盒中心
    group.position.add(center);
    modelClone.position.sub(center);

    const matrixWorldInvert = model.parent!.matrixWorld.clone();
    group.position.applyMatrix4(matrixWorldInvert);

    this.layerOneCloneGroupWorldPos.copy(group.position);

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
    addSceneLight(this.scene2, 2, 1);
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

    this.layerTwoCloneGroup = group;

    this.currentSceneNumber = 3;
    this.scene3.add(this.mask2!);
    this.scene3.add(group);
    addSceneLight(this.scene3, 2, 1);

    // 四元数插值（球面线性插值）
    applyQuaternionRotation(group, this.app.orbitControls.object.quaternion, 0);
    gsap.to(group.position, {
      x: destination.x,
      y: destination.y,
      z: destination.z,
      duration: 0.5,
    });
  }

  // 控制设备状态颜色显示
  deviceStatusColorDisplay(item: any) {
    // const statusToColorMap = {
    //   "": this.itemPoint[2],
    //   "0": this.itemPoint[1],
    //   "1": this.itemPoint[0],
    // };
    const statusToColorMap = {
      "": this.itemPoint[2],
      "true": this.itemPoint[1],
      "false": this.itemPoint[0],
    };
    return statusToColorMap[item.isError] || this.itemPoint[2]; // 默认值处理，如果status不在映射中，则返回默认颜色
  }

  // 创建板卡包围盒
  createCardBox(modelInfo: ModelInfo, object3D: THREE.Object3D) {
    if (!modelInfo.code || !modelInfo.name.includes(config.modelName.cardName))
      return;
    // 获取模型的边界盒
    boundingCalculator.calculateWithoutTransform(object3D);

    // 创建包围盒的线条
    const boxMaterial = new THREE.MeshBasicMaterial({
      color: 0xcccccc,
      opacity: 0.45,
      transparent: true,
      depthWrite: false,
    });

    const boundingBoxMesh = new THREE.Mesh(geometry, boxMaterial);
    boundingCalculator.writeToBoxObject(boundingBoxMesh);
    boundingBoxMesh.scale.addScalar(0.001);

    boundingBoxMesh.position.add(object3D.position);
    object3D.parent!.add(boundingBoxMesh);
    // 修改报警包围盒颜色
    this.boardCardBox[modelInfo.code] = {
      model: boundingBoxMesh,
    };
  }

  // 组件DMI调用
  componentCallDMI(port: string) {
    if (port == "I端") {
      port = "Q1";
    } else if (port == "II端") {
      port = "Q2";
    }
    const trainCode = this.selectedValue!.trainCode.replace("T", "");
    let themeCode = this.lineCode + "_" + trainCode + "_VOBC_DMI_" + port;
    let topicInfo = this.user.getTopicInfo(themeCode);

    if (topicInfo) {
      this.popTopicCode = themeCode;
      this.popHeader = topicInfo.themeName;
      this.showDialog = true;
      this.dialogComp.contentHeight = 380;
      this.dialogComp.popTopicCode = themeCode;
      this.dialogComp.loadData();
      //this.openDialog(themeCode,topicInfo.themeName)
      this.changeDetectorRef.detectChanges();
    } else {
      this.message.create("warning", "未查找到监控视图！");
      return;
    }
  }

  onHideForDMI(visible: boolean) {
    this.dialogComp.destoy();
  }

  ModelChange(type: any) {
    this.app.orbitControls.enabled = !type;
    this.firstPerson.enabled = type;
  }

  // 鼠标按下事件
  async onMouseDown(event: MouseEvent) {
    this.hasMoved = false;
    this.mouseLeftDownPosition = { x: event.offsetX, y: event.offsetY };
    if (this.currentSceneNumber == 2 || this.currentSceneNumber == 3) {
      if (event.button === 0) {
        this.mouseDown = true;
      }
    }
    // 判断是否是右键按下
    if (event.button == 2) {
      this.rightMouseDown = true;
      this.mouseLeftDownPosition = { x: event.offsetX, y: event.offsetY };
    }
  }

  onDeviceStatusChange() {
    this.isAlarmDetailShow = false;
    this.cardAlarmItems = {};
  }

  mouseLeftDownPosition = { x: 0, y: 0 };

  // 鼠标抬起事件
  onMouseUp(event: MouseEvent) {
    const cameraPosition = this.app.orbitControls.object.position.clone();
    if (event.button === 0) {
      const cameraDirection = new THREE.Vector3(0, 0, -1);
      cameraDirection.applyQuaternion(this.app.orbitControls.object.quaternion);
      if (this.currentSceneNumber === 1 && !this.hasMoved) {
        const modelPosition = cameraPosition
          .clone()
          .add(cameraDirection.clone().multiplyScalar(1));
        this.handleSceneOneClick(event, modelPosition);
      } else if (this.currentSceneNumber === 2) {
        if (event.button == 0) this.mouseDown = false;
        if (this.hasMoved) return;
        this.handleSceneTwoClick(event, cameraPosition, cameraDirection);
      } else if (this.currentSceneNumber === 3) {
        this.mouseDown = false;
      }
    } else if (event.button === 2) {
      this.rightMouseDown = false;
    }
  }

  // scene1点击处理
  handleSceneOneClick(event: MouseEvent, modelPosition: THREE.Vector3) {
    this.mouse.x = (event.offsetX / this.container.clientWidth) * 2 - 1;
    this.mouse.y = -(event.offsetY / this.container.clientHeight) * 2 + 1;
    this.raycaster.setFromCamera(this.mouse, this.app.camera);
    const intersects = this.raycaster.intersectObject(this.modelGroup, true);

    if (intersects.length > 0) {
      const object = intersects[0].object;
      if (object instanceof THREE.Mesh) {
        const model = findModelRootNode(object);
        if (model) {
          const userData = model.userData as ModelUserData;

          if (userData.name.includes(config.cabinet)) {
            this.layerOneHiddenModel = model;
            this.handleCabinetClick(model, userData.name, modelPosition);
          } else if (userData.name.includes(config.modelName.dmiName)) {
            const name = userData.name.split("_")[2];
            this.componentCallDMI(name);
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
      const object = intersects[1]?.object;
      if (object instanceof THREE.Mesh) {
        const node = findModelRootNode(object);
        if (node) {
          const userData = node.userData as ModelUserData;
          if (userData.name.includes(config.modelName.cardName)) {
            const modelClone = cloneObject(node, false);
            const destination = cameraPosition
              .clone()
              .add(cameraDirection.clone().multiplyScalar(0.5));
            this.handleBanKaClick(modelClone, node, destination);
            this.pageLevel = 3;
            if (userData.code) {
              setTimeout(() => {
                this.sidebarRightComponent.requestDeviceData(userData.code);
              })
            }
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
    this.sceneTwoModelPop(model, modelPosition);
    this.executeFilterFunction(modelName);
    this.pageLevel = 2;
    //TODO:这里应该是让第二层的复制模型等于modelClone，第一层layerOneHiddenModel隐藏掉
    this.layerOneHiddenModel!.visible = false;
    // 让控制器有机会执行mouseUp
    setTimeout(() => {
      this.firstPerson.enabled = false;
    });
  }

  // 处理scene2点击板卡逻辑
  handleBanKaClick(
    modelClone: THREE.Object3D,
    node: THREE.Object3D,
    destination: THREE.Vector3
  ) {
    this.sceneThreeModelPop(modelClone, destination);
    this.firstPerson.enabled = false;
    this.layerTwoHiddenModel = node;
    node.visible = false;
    this.firstPerson.enabled = false;
    this.layerTwoHiddenModel = node;
    node.visible = false;
    this.changeDetectorRef.markForCheck();
    this.changeDetectorRef.detectChanges();
  }

  // 缩放值积累
  cabinetDeltaYAccumulated = 0;
  boardCardDeltaYAccumulated = 0;

  // 鼠标滚轮事件
  onWheel(event: WheelEvent) {
    event.preventDefault();
    if (this.currentSceneNumber == 2) {
      this.cabinetDeltaYAccumulated += event.deltaY * 0.001;
      if (this.cabinetDeltaYAccumulated > 0.5) {
        this.cabinetDeltaYAccumulated = 0.5;
      } else if (this.cabinetDeltaYAccumulated < -2) {
        this.cabinetDeltaYAccumulated = -2;
      }
      let scale = 1 - this.cabinetDeltaYAccumulated;
      this.layerOneCloneGroup!.scale.set(scale, scale, scale);
    } else if (this.currentSceneNumber == 3) {
      this.boardCardDeltaYAccumulated += event.deltaY * 0.001;
      if (this.boardCardDeltaYAccumulated > 0.5) {
        this.boardCardDeltaYAccumulated = 0.5;
      } else if (this.boardCardDeltaYAccumulated < -2) {
        this.boardCardDeltaYAccumulated = -2;
      }
      let scale = 1 - this.boardCardDeltaYAccumulated;
      this.layerTwoCloneGroup!.scale.set(scale, scale, scale);
    }
  }

  // 鼠标双击事件
  async onDblClick(event: MouseEvent) {
    if (this.currentSceneNumber == 1) {
      return;
    } else if (this.currentSceneNumber == 2) {
      await positionTransition(
        this.layerOneCloneGroup!.position,
        this.layerOneCloneGroupWorldPos
      );

      while (this.scene2.children.length > 0) {
        this.scene2.remove(this.scene2.children[0]);
      }
      if (this.layerOneHiddenModel) {
        this.layerOneHiddenModel.visible = true;
        this.layerOneHiddenModel = undefined;
        this.layerOneCloneGroup = undefined;
      }
      this.currentSceneNumber = 1;
      this.pageLevel = 0;

      this.app.renderer.domElement.removeEventListener(
        "wheel",
        this.onWheelBind
      );
      this.cabinetDeltaYAccumulated = 0; // 缩放清0
      setTimeout(() => {
        this.firstPerson.enabled = true;
      });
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
      this.pageLevel = 2;
      const userData = this.layerOneHiddenModel.userData as ModelUserData;
      this.executeFilterFunction(userData.name);
    }
  }

  lastUpdateTime = 0;
  maxFps = 50;

  // 鼠标移动事件
  onPointerMove(event: MouseEvent) {
    if (Date.now() - this.lastUpdateTime < 1000 / this.maxFps) return;
    this.lastUpdateTime = Date.now();

    const currentMousePosition = { x: event.offsetX, y: event.offsetY };
    this.mousePosition.x = event.offsetX;
    this.mousePosition.y = event.offsetY;
    this.mouse.x = (event.offsetX / this.container.clientWidth) * 2 - 1;
    this.mouse.y = -(event.offsetY / this.container.clientHeight) * 2 + 1;
    const distanceX = Math.abs(
      currentMousePosition.x - this.mouseLeftDownPosition.x
    );
    const distanceY = Math.abs(
      currentMousePosition.y - this.mouseLeftDownPosition.y
    );
    // 右键控制平移
    if (this.rightMouseDown) {
      if (this.currentSceneNumber == 2) {
        if (this.layerOneCloneGroup) {
          // 计算相机的朝向、右向、上向
          const cameraDirection = new THREE.Vector3(0, 0, -1);
          const up = new THREE.Vector3(0, 1, 0); // 垂直向上的向量
          cameraDirection
            .applyQuaternion(this.app.camera.quaternion)
            .normalize();
          const cameraRight = new THREE.Vector3();
          cameraRight.crossVectors(cameraDirection, up).normalize();
          const cameraUp = new THREE.Vector3();
          cameraUp.crossVectors(cameraDirection, cameraRight);
          // 应用移动
          this.layerOneCloneGroup.position.add(
            cameraRight.clone().multiplyScalar(event.movementX * 0.003)
          );
          this.layerOneCloneGroup.position.add(
            cameraUp.clone().multiplyScalar(event.movementY * 0.003)
          );
        }
      } else if (this.currentSceneNumber == 3) {
        if (this.layerTwoCloneGroup) {
          const cameraDirection = new THREE.Vector3(0, 0, -1);
          const up = new THREE.Vector3(0, 1, 0); // 垂直向上的向量
          cameraDirection
            .applyQuaternion(this.app.camera.quaternion)
            .normalize();
          const cameraRight = new THREE.Vector3();
          cameraRight.crossVectors(cameraDirection, up).normalize();
          const cameraUp = new THREE.Vector3();
          cameraUp.crossVectors(cameraDirection, cameraRight);
          // 应用移动
          this.layerTwoCloneGroup.position.add(
            cameraRight.clone().multiplyScalar(event.movementX * 0.003)
          );
          this.layerTwoCloneGroup.position.add(
            cameraUp.clone().multiplyScalar(event.movementY * 0.003)
          );
          this.mouseLeftDownPosition = { x: event.offsetX, y: event.offsetY };
        }
      }
    } else if (distanceX > 5 || distanceY > 5) {
      this.mouseLeftDownPosition = currentMousePosition;
      this.hasMoved = true;
      this.raycaster.setFromCamera(this.mouse, this.app.camera);
      let intersects;
      if (this.currentSceneNumber == 1) {
        intersects = this.raycaster.intersectObject(this.trainModel, true);
        if (intersects.length > 0) {
          const whiteList = [
            config.modelName.ATC,
            config.modelName.DMI,
            config.modelName.cardName,
            "HMI",
          ]; // 添加白名单对象名字
          const object = intersects[0].object;
          const model = findModelRootNode(object);

          if (
            model &&
            whiteList.some((item) => model.userData[config.name].includes(item))
          ) {
            document.body.style.cursor = config.pointer;
          } else {
            document.body.style.cursor = config.default;
          }
        } else {
          document.body.style.cursor = config.default;
        }
      } else if (this.currentSceneNumber == 2) {
        if (this.mouseDown) {
          if (this.layerOneCloneGroup) {
            let vector = new THREE.Vector3(event.movementY, event.movementX, 0);
            vector.applyQuaternion(this.app.camera.quaternion);
            const deltaEuler = new THREE.Euler(
              0.005 * vector.x,
              0.005 * vector.y,
              0.005 * vector.z,
              "XYZ"
            );
            const deltaQuaternion = new THREE.Quaternion().setFromEuler(
              deltaEuler
            );
            this.layerOneCloneGroup.quaternion.multiplyQuaternions(
              deltaQuaternion,
              this.layerOneCloneGroup.quaternion
            );
          }
        }
        intersects = this.raycaster.intersectObject(this.scene2, true);
      } else if (this.currentSceneNumber == 3) {
        if (this.mouseDown) {
          if (this.layerTwoCloneGroup) {
            let vector = new THREE.Vector3(event.movementY, event.movementX, 0);
            vector.applyQuaternion(this.app.camera.quaternion);
            const deltaEuler = new THREE.Euler(
              0.005 * vector.x,
              0.005 * vector.y,
              0.005 * vector.z,
              "XYZ"
            );
            const deltaQuaternion = new THREE.Quaternion().setFromEuler(
              deltaEuler
            );
            this.layerTwoCloneGroup.quaternion.multiplyQuaternions(
              deltaQuaternion,
              this.layerTwoCloneGroup.quaternion
            );
          }
        }
      }
    }
  }

  onWheelBind = this.onWheel.bind(this);
  onMouseUpBind = this.onMouseUp.bind(this);
  onDblClickBind = this.onDblClick.bind(this);
  onMouseDownBind = this.onMouseDown.bind(this);
  onPointerMoveBind = this.onPointerMove.bind(this);

  OnDeviceStatusListChange(item: string) {
    if (!this.layerTwoCloneGroup) {
      const cameraPosition = this.app.orbitControls.object.position.clone();
      const cameraDirection = new THREE.Vector3(0, 0, -1);
      cameraDirection.applyQuaternion(this.app.orbitControls.object.quaternion);
      const destination = cameraPosition
        .clone()
        .add(cameraDirection.clone().multiplyScalar(1.5));

      this.layerOneCloneGroup?.traverse((node) => {
        if (node.userData[config.code] == item) {
          const modelClone = cloneObject(node, false);

          this.sceneThreeModelPop(modelClone, destination);
          this.app.orbitControls.enabled = false;
          this.layerTwoHiddenModel = node;
          node.visible = false;
          this.pageLevel = 3;
          this.sidebarRightComponent.requestDeviceData(item);
        }
      });
    }
  }
  OnDataServiceChange(event: any) { }

  // 切换1端2端
  onChangeSelect(index: any) {
    this.selectIndex = -1;
    this.selectIndex2 = -1;
    if (index == 1) {
      this.selectedButton = config.left;
    } else {
      this.selectedButton = config.right;
    }
    this.firstPerson.cameraHeight = 4;
    this.selectedBtn = index;
    this.dmiStation = this.selectedBtn == 1 ? this.frontSpeed : this.rearSpeed
    let { x, y, z } = this.currentTrainPos;
    gsap.to(this.app.camera.position, {
      x: x + 33.5 * (index === 1 ? 1 : -1),
      y: y,
      z: z,
      duration: 0.5,
    });
    gsap.to(this.app.camera.rotation, {
      x: 0,
      y: 1.538 * (index === 1 ? -1 : 1),
      z: 0,
      duration: 0.5,
    });
    this.changeDetectorRef.detectChanges()
  }

  // 切换显示I端II端设备
  onChangeSelectItem(item: any, index: any, index2: any) {
    this.selectIndex3 = -1;
    this.firstPerson.cameraHeight = 4;
    let { x, y, z } = this.currentTrainPos;
    this.selectedBtn = index;
    this.dmiStation = this.selectedBtn == 1 ? this.frontSpeed : this.rearSpeed
    if (index == 1) {
      this.selectIndex = index2;
      this.selectIndex2 = -1;
    } else {
      this.selectIndex2 = index2;
      this.selectIndex = -1;
    }
    gsap.to(this.app.camera.position, {
      x: x + item.position[0],
      y: y + item.position[1],
      z: z + item.position[2],
      duration: 1.0,
    });

    gsap.to(this.app.camera.rotation, {
      x: item.rotation[0],
      y: item.rotation[1],
      z: item.rotation[2],
      duration: 0.5,
    });
  }

  // 切换显示车体设备
  onChangeSelectItem2(item: any, index: any) {
    this.selectIndex3 = index;
    this.selectIndex2 = -1;
    this.selectIndex = -1;
    let { x, y, z } = this.currentTrainPos;
    if (index < 2) {
      // 雷达 速度传感器 降低第一人称视角
      this.firstPerson.cameraHeight = 2;
    } else {
      this.firstPerson.cameraHeight = 4;
    }
    gsap.to(this.app.camera.position, {
      x: x + item.position[0],
      y: y + item.position[1],
      z: z + item.position[2],
      duration: 1.0,
    });

    gsap.to(this.app.camera.rotation, {
      x: item.rotation[0],
      y: item.rotation[1],
      z: item.rotation[2],
      duration: 0.5,
    });
  }

  // 固定车外视角
  changeCameraOut() {
    this.firstPerson.cameraHeight = 4;
    let { x, y, z } = this.currentTrainPos;
    gsap.to(this.app.camera.position, {
      x: x + 45,
      y: y,
      z: z,
      duration: 1.0,
    });

    gsap.to(this.app.camera.rotation, {
      x: -0.3,
      y: 1.57,
      z: 0,
      duration: 0.5,
    });
  }

  // 过滤当前机柜内板卡数据
  filterCurrentCabinetCard(cabinet: string) {
    // 筛选该机柜报警板卡数据
    const currentCabinetCard = this.globalDataStructure.boardCardMap;
    const filteredData = Object.keys(currentCabinetCard).filter(
      (key) => currentCabinetCard[key].cabinetName == cabinet
    );

    const filterArray = new Set(filteredData);
    this.currentCabinetAlarmCard = this.alarmCard.filter((item) =>
      filterArray.has(item.id)
    );
    this.currentCabinetAlarmCard = [...this.currentCabinetAlarmCard];
  }

  executeFilterFunction(cabinet: string) {
    this.timer2 = setInterval(() => {
      if (this.currentSceneNumber == 2) {
        this.filterCurrentCabinetCard(cabinet);
      } else {
        clearInterval(this.timer2);
      }
    }, 1000);
  }

  // 调用二维组件报警处理
  onDealAlarm(item: any) {
    this.cardAlarmItems = item;
    this.isAlarmDetailShow = true;
  }

  //  调用报警列表更多组件
  moreAlarmItemClick() {
    this.ngModal
      .create(
        AlarmItemComponent,
        {
          lineId: this.lineId,
          trainId: this.trainId,
          action: "edit",
        },
        { size: 1080 }
      )
      .subscribe((res) => { });
  }

  // 窗口变化监听
  @HostListener("window:resize", ["$event"])
  onWindowResize(event: Event) {
    // 在窗口大小变化时更新渲染
    this.app.onWindowResize();
  }

  animate() {
    this.lastRaf = requestAnimationFrame(() => {
      this.animate();
    });

    if (this.sceneLoaded == false) return;
    this.app.render();
    this.app.renderer.clearDepth();
    this.app.renderer.render(this.scene2, this.app.camera);
    this.app.renderer.clearDepth();
    this.app.renderer.render(this.scene3, this.app.camera);
    if (this.firstPerson && this.firstPerson.enabled) {
      this.firstPerson.update();
    }
  }

  // 组件卸载-------------------------------------------------------------------
  ngOnDestroy() {
    if (this.app) {
      this.app.dispose();
      cancelAnimationFrame(this.lastRaf);
      this.container.removeChild(this.app.renderer.domElement);
      clearInterval(this.timer);
    }
    // 取消事件监听
    this.app.renderer.domElement.removeEventListener(
      "pointermove",
      this.onPointerMoveBind
    );
    this.app.renderer.domElement.removeEventListener(
      "mousedown",
      this.onMouseDownBind
    );
    this.app.renderer.domElement.removeEventListener(
      "mouseup",
      this.onMouseUpBind
    );

    if (this.timer1) clearInterval(this.timer1);
    if (this.timer2) clearInterval(this.timer2);

    if (this.socketClient) this.socketClient.unsubscribe();
    if (this.crrcWebsocketService) this.crrcWebsocketService.closeWebsocket();
  }
}

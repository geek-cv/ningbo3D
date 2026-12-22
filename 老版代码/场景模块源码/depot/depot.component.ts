import {
  Component,
  Renderer2,
  OnInit,
  ViewChild,
  ElementRef,
  HostListener,
  AfterViewInit,
  ChangeDetectorRef,
} from "@angular/core";

import { Router, NavigationExtras, ActivatedRoute } from "@angular/router";

import gsap from "gsap";

import * as THREE from "three";
import { Location } from "@angular/common";
import { keyBy } from "lodash";
import * as echarts from "echarts";

import App from "../scripts/three/App";
import { ITopic } from "@shared/types";
import { CrrcUser } from "@shared/models/crrc-user";
import { DEFAULT_THEME_TYPE } from "@shared/constants/base-constants";
import { MonitoringService } from "../../services/monitoring.service";
import { EqupmentHost } from "@shared/services/http-services/crrc-api-prefix";
import { CrrcWebsocketService } from "@shared/services/http-services/crrc-websocket.service";

import { NzMessageService } from "ng-zorro-antd/message";
import { MonitoringWholeLineModelComponent } from "../component/whole-line-model/whole-line-model.component";
import { ModalHelper } from "@delon/theme";

import { boundingCalculator } from "../scripts/three/utils/BoundingCalculator";
import { startSimPositioning } from "../scripts/three/positioning";

import { AlarmItemComponent } from "../../../..//layout/default/header/components/warning/alarm-item.component";

import {
  calculateMousePosition,
  createRaycaster,
  getIntersectedObject,
  extractTrainPosition,
  sortTrainList,
  highLightTheModel,
} from "../wholeLine/index";

import {
  loadModel2,
  addSceneLight,
  idToName,
  cloneObject,
  returnLoadModel,
  readDeviceStatus,
  positiveCulling,
  instantiationLoad,
  applyNormalDefaultStateSetting,
  getCameraPositionAndDirection,
  modifyCacheState,
  isCache,
} from "../scripts/three/utils/index";
import { config } from "./config";

import {
  SceneJson,
  StateAspect,
  ModelInfo,
  ModelUserData,
} from "../scripts/three/utils/type";

import DynamicTextSprite from "../scripts/three/DynamicTextSprite";
import TourControls from "../scripts/three/TourControls";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

type ModelData = {
  modelName: string;
  code: string;
  position: [number, number, number];
  rotation: [number, number, number, string];
  center: THREE.Vector3;
  model: THREE.Object3D;
  children: CardMap;
};
type CardMap = {
  [boardId: number]: {
    code: string;
    position: [number, number, number];
    rotation: [number, number, number, string];
  };
};

const geometry = new THREE.BoxGeometry();
@Component({
  selector: "app-depot",
  templateUrl: "./depot.component.html",
  styleUrls: ["./depot.component.scss"],
})
export class MonitoringSceneDepotComponent implements OnInit, AfterViewInit {
  // 创建三维场景结构
  app!: App;
  container!: HTMLElement; // canvas渲染容器
  lastRaf = -1; // 上一个渲染动画的句柄
  private trainClient: any;
  lineCode: string = "";
  private user: CrrcUser;
  timer = null;
  line: any = {};
  lineId = "";
  sectionId: string = "";
  topicInfo: ITopic;
  topicCode: string = "";
  stationCode: string = "";
  currentStationName: string = "";
  segmentCodeMap: any;

  currentPage: number = 1;
  timerAnims = [];
  isAlarmDetailShow: boolean = false;
  cardAlarmItems: any = {};
  firstPerson!: TourControls;
  threePerson!: OrbitControls;
  controls!: OrbitControls | TourControls;
  isFirstPerson: boolean = false;
  isDeviceModelShow: boolean = false; // 是否显示模型设备弹窗
  deviceName: string = "";
  themeId: string = "";
  sceneLoaded = false;
  allTrainDetails = {};
  modelNameArray: { id: string; name: string }[] = []; // id名称对照
  currentViewTrain: string | null = null;
  loadFailureModelMap: { [modelId: string]: string } = {}; // 加载失败模型映射

  isTrainDeviceModuleShow: boolean = false;
  selectSprite: THREE.Sprite = null;

  deviceBoundingBox: {
    [name: string]: {
      model: THREE.Mesh;
    };
  } = {}; // 报警设备包围盒

  deviceStatus: {
    name: string;
    stateAspects: StateAspect[];
  }[] = []; // 模型状态数据
  trainList: any = [];
  trainModel: THREE.Object3D | null = null;
  private crrcWebsocketService: CrrcWebsocketService;
  private socketClient: any;
  //所有设备状态
  globalDeviceStatus: {
    [deviceName: string]: {
      itemValue: any;
      isError: boolean;
      stamp: string;
    };
  } = {};
  selectDevice: any = {};
  deviceStateAspects: StateAspect[] = [];

  // 把模型进行分组
  modelGroup: THREE.Group = new THREE.Group(); // 模型组
  textBoard: THREE.Group = new THREE.Group(); // 文字组
  highLightGroup: THREE.Group = new THREE.Group(); // 模型高亮报警组
  trainModels: THREE.Group = new THREE.Group();
  instantiationTreeMesh!: THREE.Group; //实例化树mesh
  private trainWebsocketService: CrrcWebsocketService;
  stationList: any = [{ name: "全线", list: [] }];

  treePositions: [number, number, number][] = [];
  instanceCount = 0;
  initalPosition: THREE.Vector3 = new THREE.Vector3();
  initalTargetPosition: THREE.Vector3 = new THREE.Vector3();

  dmiStation = {
    trainName: "",
    speed: "",
    NextStation: "",
    Destination: "",
    serviceNum: "",
    TrainNum: "",
  };

  // page右侧页面
  deviceType: string = "";

  deviceList = [
    { label: "信号机", value: "信号机" },
    { label: "道岔", value: "道岔" },
    { label: "转辙机", value: "转辙机" },
  ];

  equipment: any = [];
  searchResultList: any = [];
  showSearchPlane: boolean = false;
  searchValue: string = "";
  leftSelectedIndex: number = 1;
  rightSelectedIndex: number = -1;
  warnLevelList: any = ["-", "-", "-", "-"];
  pieChart: any = null;
  lineChart: any = null;
  percent: number = 0;

  // 告警列表-------------------------------------------------------------------
  alarms: any = [];

  @ViewChild("page", { static: true }) page?: ElementRef;
  @ViewChild(MonitoringWholeLineModelComponent)
  wholeLineModelComponent: MonitoringWholeLineModelComponent;

  constructor(
    public router: Router,
    private route: ActivatedRoute,
    private location: Location,
    private message: NzMessageService,
    private ngModal: ModalHelper,
    private changeDetectorRef: ChangeDetectorRef,
    private service: MonitoringService
  ) {
    this.crrcWebsocketService = new CrrcWebsocketService();
    this.trainWebsocketService = new CrrcWebsocketService();
    this.user = CrrcUser.shareInstance(CrrcUser);
    this.line = this.user.findLineByCode(this.user.currentLine);

    this.topicInfo = this.user.getTopicInfoByType(
      "B",
      DEFAULT_THEME_TYPE.ZCT,
      this.user.currentLine
    );
    this.themeId = this.topicInfo.id;
    this.lineId = this.user.lineId;
    this.lineCode = this.line.lineCode;

    this.route.queryParams.subscribe((params) => {
      this.stationCode = params["code"];
    });
  }

  ngOnInit(): void {
    this.getAllStationData();
    this.initChart();
    this.getAlarmLevelData();
    this.getAlarmMonthData();
    if (!isCache.depot) {
      this.loadingAnimate();
    } else {
      this.sceneLoaded = true;
    }
    this.timer = setInterval(() => {
      this.getAlarmLevelData();
      this.getAlarmMonthData();
    }, 30000);
  }

  ngAfterViewInit() {
    this.initThree();
    this.animate();

    let code = this.lineCode + "_ALL_ZCT_M1";
    this.getZctAllData(code);
  }

  async getAllStationData() {
    this.service
      .queryStationList({ lineId: this.lineId, stationTypes: ["CLD", "TCC"] })
      .subscribe((data) => {
        const currentStationData = data.find(
          (item: any) => item.stationCode == this.stationCode
        );
        if (!currentStationData) return;
        this.sectionId = currentStationData.sectionId;
        this.currentStationName = currentStationData.stationName;
        this.getAlarmListData();
        const url: string = currentStationData.jsonPath;

        this.requestSceneData(url).then(() => {
          modifyCacheState("depot");
          this.getSegmentData();
          this.app.renderer.domElement.addEventListener(
            "pointermove",
            this.onPointerMoveBind
          );
        });
      });
  }

  // 初始化场景
  initThree() {
    const container = document.getElementById("depotContainer");
    this.container = container!;
    this.app = new App(container!);
    this.app.orbitControls.update();

    addSceneLight(this.app.scene);

    this.app.viewingAngleControl();

    this.app.addBackground("pureSky", true);

    // 开启阴影
    // this.app.shadowMap();

    // 模型组
    this.app.scene.add(this.modelGroup);
    // 文字标签组
    this.app.scene.add(this.textBoard);
    // 高亮组
    this.app.scene.add(this.highLightGroup);
    // 列车组
    this.app.scene.add(this.trainModels);

    this.app.renderer.domElement.addEventListener(
      "contextmenu",
      function (event) {
        event.preventDefault();
      }
    );
    this.app.addPlane(65536, 65536, 512, "blue", this.app.camera.position);

    this.backToInitPosition();

    // 第一人称控制
    this.firstPerson = new TourControls(
      this.app.scene,
      this.app.camera,
      this.app.renderer.domElement,
      this.modelGroup.children,
      { cameraHeight: 2 }
    );

    // 第三人称控制
    this.threePerson = this.app.orbitControls;
    this.app.orbitControls.maxDistance = 150;
    this.app.orbitControls.screenSpacePanning = false;
    this.controls = this.threePerson;

    let timer = setInterval(() => {
      this.textBoard.children.forEach((node: any) => {
        let distance = this.app.camera.position.distanceTo(node.position);
        node.visible = distance < 50;
      });

      this.textBoard.children.forEach((node: any) => {
        let distance = this.app.camera.position.distanceTo(node.position);
        if (node.name.includes("车站") || node.name.includes("信号设备室")) {
          node.visible = distance < 300;
        } else {
          node.visible = distance < 10;
        }
      });

      this.trainModels.children.forEach((node) => {
        let distance = this.app.camera.position.distanceTo(node.position);
        node.visible = distance < 300;
      });
    }, 1500);

    this.timerAnims.push({ timeNo: timer });
  }

  // 加载场景数据
  async requestSceneData(url: string) {
    try {
      const sceneData = await this.fetchSceneData(url);
      const stationGroup = this.createStationGroup(sceneData);

      if (sceneData.cameras?.length > 0) {
        sceneData.cameras.forEach((item) => {
          if (item.name == "初始视角") {
            const traget = item.targetPosition;
            const pos = item.position;

            this.initalPosition.set(pos[0], pos[1], pos[2]);

            this.initalTargetPosition.set(traget[0], traget[1], traget[2]);

            this.backToInitPosition();
          }
        });
      }
      this.modelGroup.add(stationGroup);
      // 查找车站所属联锁区
      let stationDevices: any = [];

      const _list = await fetch("/3d/models/_list.json"); // 获取id对应表
      this.modelNameArray = await _list.json();

      await this.processSceneModels(sceneData, stationGroup, stationDevices);

      // 加载实例化树模型
      instantiationLoad("Tree", this.treePositions, (model) => {
        this.modelGroup.add(model);
      });

      this.stationList.push({
        list: stationDevices,
      });

      this.equipment = this.stationList[1].list;

      // 添加鼠标事件监听器
      this.app.renderer.domElement.addEventListener(
        "mousedown",
        this.onMouseDownBind
      );
    } catch (error) {
      console.error(error);
    }
  }

  // 获取场景数据
  async fetchSceneData(url: string) {
    const resp = await fetch(url);
    return resp.json();
  }

  // 创建车站组
  createStationGroup(data: SceneJson): THREE.Group {
    const stationGroup = new THREE.Group();
    stationGroup.name = data.name;

    return stationGroup;
  }

  // 处理场景模型
  async processSceneModels(
    data: SceneJson,
    stationGroup: THREE.Group,
    stationDevices: any[]
  ) {
    for await (const model of data.models) {
      let device, modelName;
      if (model.modelId !== "GROUP") {
        modelName = idToName(model.modelId, this.modelNameArray);
        device = await readDeviceStatus(modelName);
      } else {
        modelName = model.modelId;
      }
      // 暂存信号机的stateAspects
      if (
        modelName.indexOf("XinHaoJi") > -1 &&
        !this.deviceStateAspects[modelName]
      ) {
        this.deviceStateAspects[modelName] = device.stateAspects;
      } else if (
        modelName.indexOf("道岔") > -1 &&
        !this.deviceStateAspects[modelName]
      ) {
        this.deviceStateAspects[modelName] = device.stateAspects;
      }

      // 如果是idToName未找到或者是要实例化的模型跳过加载

      if (model.name == "Tree") {
        this.treePositions.push(model.position);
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

      if (model.code !== "") {
        let nameArr = model.name.split("_");
        let displayName;
        const displayNames = model.code.split(":");

        if (displayNames.length > 1) {
          displayName = displayNames[1];
        } else {
          displayName = displayNames[0];
        }

        stationDevices.push({
          name: nameArr[0] + "_" + displayName,
          type: nameArr[0],
          mesh: nodeLevel1,
          code: displayNames[0],
        });

        this.createLabel(
          nodeLevel1.position,
          model.code, // 显示字体
          nameArr[0] // 类型
        );
      }

      if (model.code) this.createDeviceBox(model, nodeLevel1);

      this.loadModelChildren(
        model.children,
        nodeLevel1,
        model.code,
        stationDevices
      );
    }
  }

  // 处理设备状态与应用状态
  async handleDeviceStatusAndApplyStates(
    node: THREE.Object3D,
    childModel: ModelInfo,
    parentCode: string,
    stationDevices: any[]
  ) {
    if (childModel.name == "信号设备室") {
      let worldPosition = new THREE.Vector3();
      node.getWorldPosition(worldPosition);
      this.createLabel(worldPosition, parentCode, "信号设备室");
    }
    if (
      childModel.code !== "" &&
      childModel.code !== "上行" &&
      childModel.code !== "下行"
    ) {
      let displayName;
      const displayNames = childModel.code.split(":");

      if (displayNames.length > 1) {
        displayName = displayNames[1];
      } else {
        displayName = displayNames[0];
      }
      stationDevices.push({
        name: childModel.name,
        type: childModel.name.split("_")[0],
        code: displayNames[0],
        mesh: node,
      });
    }

    // 隐藏车站顶部
    if (childModel.name === "Station_Ding") {
      node.visible = false;
      node.position.y += 100;
    }
  }

  async loadModelChildren(
    children: ModelInfo[],
    parentNode: THREE.Object3D,
    parentCode: string,
    stationDevices: any[]
  ) {
    for await (const childModel of children) {
      const childName = idToName(childModel.modelId, this.modelNameArray);
      const board = await loadModel2(
        childName,
        childModel.name,
        childModel.code,
        parentNode,
        childModel.position,
        childModel.rotation,
        childModel.scale,
        childModel.visible
      );

      await this.handleDeviceStatusAndApplyStates(
        board,
        childModel,
        parentCode,
        stationDevices
      );

      if (childModel.children.length > 0) {
        await this.loadModelChildren(
          childModel.children,
          board,
          childModel.code,
          stationDevices
        );
      }
    }
  }

  // 创建板卡包围盒
  createDeviceBox(modelInfo: ModelInfo, object3D: THREE.Object3D) {
    const keywords = ["信号机", "转辙机", "道岔"];

    const isMatch = keywords.some((keyword) =>
      modelInfo.name.startsWith(keyword)
    );

    if (!isMatch) return;

    // 从父节点剥离，但不撤销自身变换
    boundingCalculator.calculateWithoutParentTransform(object3D);

    // 创建包围盒的线条
    const boxMaterial = new THREE.MeshBasicMaterial({
      color: 0xff0000,
      opacity: 0,
      transparent: true,
    });

    const boundingBoxMesh = new THREE.Mesh(geometry, boxMaterial);

    // 输出到包围盒物体
    boundingCalculator.writeToBoxObject(boundingBoxMesh);

    boundingCalculator.reset();

    boundingBoxMesh.scale.addScalar(0.001);

    object3D.parent!.add(boundingBoxMesh);

    // 修改报警包围盒颜色
    this.deviceBoundingBox[modelInfo.code] = {
      model: boundingBoxMesh,
    };
  }

  onPointerMoveBind = this.onPointerMove.bind(this);
  lastUpdateTime = 0;
  maxFps = 30;

  onPointerMove(event: MouseEvent) {
    if (Date.now() - this.lastUpdateTime < 1000 / this.maxFps) return;
    this.lastUpdateTime = Date.now();
    // 计算点击位置的二维向量
    let mousePosition = calculateMousePosition(event, this.container);

    // 创建射线投射器
    let raycaster = createRaycaster(mousePosition, this.app.camera);

    // 检测射线与模型的交点
    let intersection = getIntersectedObject(raycaster, this.app.scene);
    // 当交点[0]存在时
    if (intersection) {
      if (
        intersection instanceof THREE.Sprite &&
        intersection.visible == true
      ) {
        if (this.selectSprite) this.selectSprite.material.color.set(0xffffff);

        if (intersection.name.includes("车辆")) {
          this.showTrainDeviceModule(intersection.name);
        }

        this.selectSprite = intersection;
        intersection.material.color.set(0xf5aa3b);
        document.body.style.cursor = "pointer";
      } else {
        if (this.isTrainDeviceModuleShow) this.closeTrainDeviceModule();
        if (this.selectSprite) {
          this.selectSprite.material.color.set(0xffffff);
          document.body.style.cursor = "default";
          this.selectSprite = null;
        }
      }
    } else {
      if (this.isTrainDeviceModuleShow) this.closeTrainDeviceModule();
      if (this.selectSprite) {
        this.selectSprite.material.color.set(0xffffff);
        document.body.style.cursor = "default";
        this.selectSprite = null;
      }
    }
  }

  showTrainDeviceModule(name: string) {
    this.currentViewTrain = name.replace("车辆", "");
    this.getTrainDeviceData();
  }

  closeTrainDeviceModule() {
    this.isTrainDeviceModuleShow = false;
    this.currentViewTrain = "";
  }

  switchTrain(item: any) {
    if (item == null) return;
    this.currentViewTrain = item;

    // 判断当前列车是否在铁轨上面
    const segmentCode = this.trainPositionData[item]?.segmentCode;

    if (!this.segmentCodeMap[segmentCode] || segmentCode == undefined) {
      this.message.warning("列车位置不在当前铁轨区段上");
      this.currentViewTrain = "";
      return;
    }

    const object = this.trainList.find((node) => node.value == item);
    let p = object.mesh.position;
    let dx,
      dy,
      dz = 0;
    dx = object.mesh.rotation.y !== 0 ? -15 : 15;
    dy = 4;
    dz = 0;
    gsap.to(this.app.orbitControls.object.position, {
      x: p.x + dx,
      y: p.y + dy,
      z: p.z + dz,
      duration: 0.5,
    });

    gsap.to(this.app.orbitControls.target, {
      x: p.x,
      y: p.y + 1,
      z: p.z,
      duration: 0.5,
    });
  }

  // 获取区段数据
  async getSegmentData() {
    const lineCode = this.lineCode.toLowerCase();

    const segmentData = await this.fetchSceneData(
      `/3d/scenes/imss-${lineCode}/区段数据/${this.currentStationName}.json`
    );

    this.segmentCodeMap = keyBy(segmentData, "code");

    this.loadTrainModel();
  }

  // 加载车壳模型
  loadTrainModel() {
    const group = new THREE.Group();
    returnLoadModel("Train_CheLiangDuan", group, (model) => {
      this.trainModel = model;
      this.trainModel.visible == false;
      model.position.y -= 0.8;
      this.getTrainDatas();
    });
  }

  // 获取列车速度详情
  getTrainDeviceData() {
    if (!this.currentViewTrain) return;
    const trainName = this.currentViewTrain.replace("Train", "T");
    this.service
      .queryAllDataGrip(`${this.lineCode}_VOBC_${trainName}_M1`, this.lineCode)
      .subscribe((data) => {
        if (data.length > 0) {
          data.forEach((item) => {
            const itemId = item.itemId.split("-")[1];
            if (itemId == "I_NextStation") {
              this.dmiStation.NextStation = item.itemValue;
            } else if (itemId == "I_Destination") {
              this.dmiStation.Destination = item.itemValue;
            } else if (itemId == "I_TrainNum") {
              this.dmiStation.TrainNum = item.itemValue;
            } else if (itemId == "I_speed") {
              const itemValue = JSON.parse(item.itemValue);
              if (itemValue) {
                this.dmiStation.speed = itemValue.value + "km/h";
              }
            } else if (itemId == "I_serviceNum") {
              this.dmiStation.serviceNum = item.itemValue;
            }
            this.dmiStation.trainName = this.currentViewTrain.replace(
              "Train",
              "T"
            );
          });
        }
      });

    this.isTrainDeviceModuleShow = true;
  }

  // 获取站场图全量数据
  async getZctAllData(code: any) {
    this.service.queryAllDataGrip(code, this.lineCode).subscribe((data) => {
      data.forEach((item: any) => {
        this.globalDeviceStatus[item.itemName] = {
          itemValue: JSON.parse(item.itemValue),
          isError: item.isError,
          stamp: item.stamp,
        };
      });
      this.initStompService();
    });
  }

  //增量数据订阅
  initStompService() {
    this.crrcWebsocketService.connect(
      `${this.lineCode}/${this.lineCode + "_ALL_ZCT_M1"}/${this.user.userName}`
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
      if (data.length <= 0) {
        return;
      }
      let res = JSON.parse(data.data);

      this.globalDeviceStatus[res.itemName] = {
        itemValue: JSON.parse(res.itemValue),
        isError: res.isError,
        stamp: res.stamp,
      };
    } catch (error) {}
  }

  /**
   * 获取数据
   *
   * */

  // 获取告警等级数据
  async getAlarmLevelData() {
    this.service
      .QueryalarmCountPerStation({ lineId: this.line.id })
      .subscribe((data) => {
        if (data.length) {
          data.forEach((item: any) => {
            if (item.name === "1") {
              this.warnLevelList[0] = item.value;
            }
            if (item.name === "2") {
              this.warnLevelList[1] = item.value;
            }
            if (item.name === "3") {
              this.warnLevelList[2] = item.value;
            }
            if (item.name === "4") {
              this.warnLevelList[3] = item.value;
            }
          });
          this.initPieChart();
        }
      });
  }

  // 获取报警数据
  getAlarmListData() {
    this.service
      .QueryMonitorAlarmData({
        pageNo: this.currentPage - 1,
        pageSize: 10,
        query: {
          lineId: this.line.id,
          sectionId: this.sectionId,
        },
      })
      .subscribe((data) => {
        this.alarms = data.content.map((item) => {
          let { monitorEqupCode, alarmOccurTime, ...other } = item;
          return {
            monitorEqupCode: item.monitorEqupCode || "-",
            data: item.alarmLatestTime.split(" ")[0] || "-",
            time: item.alarmLatestTime.split(" ")[1] || "-",
            ...other,
          };
        });
        this.changeDetectorRef.markForCheck();
        this.changeDetectorRef.detectChanges();
      });
  }

  // 获取左侧图表数据
  async getAlarmMonthData() {
    this.service
      .QueryalarmCountPerMonth({ lineId: this.line.id })
      .subscribe((data) => {
        let xAxisData = [];
        let yAxisData = [];
        data.forEach((item: any) => {
          xAxisData.push(item.month + "月");
          yAxisData.push(item.alarmCount);
        });
        const option: any = {
          tooltip: {
            trigger: "item",
            borderColor: "#fff",
            position: ["80%", "20%"], // 设置标签位置，位于饼图的右上方
          },
          legend: {
            left: "right",
            top: "5%",
            textStyle: {
              color: "#E2E2E2",
            },
          },
          grid: {
            top: "20%",
            left: "3%",
            right: "1%",
            bottom: "0%",
            containLabel: true,
          },
          xAxis: [
            {
              type: "category",
              axisLine: {
                lineStyle: {
                  // X 轴颜色配置
                  color: "#CFD8E8",
                },
              },
              data: xAxisData,
            },
          ],
          yAxis: [
            {
              axisLine: {
                lineStyle: {
                  // X 轴颜色配置
                  color: "#CFD8E8",
                },
              },
              name: "单位：数量",

              nameTextStyle: {
                color: "#AFD8EB",
              },
              type: "value",
              min: 0,
              splitLine: {
                lineStyle: {
                  color: "rgba(144,144,144,0.5)",
                },
              },
            },
          ],
          series: [
            {
              name: "报警数量",
              data: yAxisData,
              type: "line",
              smooth: false, // 折线是否是光滑的
              itemStyle: {
                color: "#ffffff", // 点的颜色
                borderColor: "#2784FF",
              },
              lineStyle: {
                width: 3,
                color: "rgb(39, 129, 252)", // 折线的颜色
              },
            },
          ],
        };
        this.setLineChart(option);
      });
  }

  trainPositionData: any = {}; // 列车位置数据
  // 获取所有列车位置
  getTrainDatas() {
    this.service
      .getTrainDatas({ lineId: this.line.id })
      .subscribe((data: any) => {
        for (let t in data) {
          const trainPos = extractTrainPosition(data[t]);
          this.updateTrainDetails(t, trainPos);
          this.updateTrainPositionData(t, trainPos);
        }

        // 创建列车模型和标签
        this.createTrainModels();

        // 排序列车列表
        this.trainList.sort(sortTrainList);

        // 初始化列车位置订阅
        setTimeout(() => {
          this.initStompTrainService();
        }, 1000);
      });
  }

  // 更新列车详细信息
  updateTrainDetails(trainName: string, trainPos: any) {
    const oldTrainDetails = this.allTrainDetails[trainName] || {};
    // 更新需要的属性，保留其他属性
    this.allTrainDetails[trainName] = {
      ...oldTrainDetails, // 保留旧的属性
      ...trainPos, // 更新新的属性
      trainName: trainName.replace(config.Train, "T"), // 更新 trainName
    };
  }

  // 更新列车的位置信息
  updateTrainPositionData(
    trainName: string,
    trainPos: { [pointCode: string]: string }
  ) {
    if (trainPos.WZLXYXBSW === "1") {
      this.trainPositionData[trainName] = {
        segmentCode: trainPos.WLQDMC + "A",
        offset: "0",
      };
    } else if (trainPos.WZLXYXBSW === "2" || trainPos.WZLXYXBSW === "3") {
      this.trainPositionData[trainName] = {
        segmentCode: trainPos.LJFQ,
        offset: trainPos.LJFQWZPY,
      };
    }
  }

  // 创建列车模型及标签
  createTrainModels() {
    for (let t in this.trainPositionData) {
      const model: any = cloneObject(this.trainModel, false);
      model.visible = false;
      model.name = t;
      this.trainModels.add(model);

      const name = t.replace("Train", "T");
      this.trainList.push({ label: name, value: t, mesh: model });
      const position = new THREE.Vector3(0, 1.5, 0);
      this.createLabel(position, name, "车辆", model);

      if (!this.segmentCodeMap[this.trainPositionData[t].segmentCode]) {
        model.visible = false;
        model.position.set(0, 1000, 0);
        continue;
      }
      // 执行列车定位
      startSimPositioning(
        model,
        this.trainPositionData[t],
        this.segmentCodeMap
      );
    }
  }

  // 处理订阅的列车数据
  onSubscribeTrain(data: any) {
    let result = JSON.parse(data.data);
    const key = Object.keys(result)[0];
    const arr = result[key];
    const trainPos = extractTrainPosition(arr);

    this.updateTrainDetails(key, trainPos);

    this.updateTrainPositionData(key, this.allTrainDetails[key]);

    if (key === this.currentViewTrain) return;

    this.updateTrainModelPosition(key);
  }

  // 更新列车模型的位置
  updateTrainModelPosition(key: string) {
    this.trainModels.children.forEach((object) => {
      if (object.name === key) {
        if (!this.segmentCodeMap[this.trainPositionData[key].segmentCode]) {
          object.visible = false;
          object.position.set(0, 1000, 0);
        } else {
          // 执行列车定位
          startSimPositioning(
            object,
            this.trainPositionData[key],
            this.segmentCodeMap
          );
        }
      }
    });
  }

  // 列车位置增量订阅
  initStompTrainService() {
    this.trainWebsocketService.message = {
      type: "subscribe",
      lineCode: [this.lineCode],
      modelCode: ["TRAIN"],
    };
    this.trainWebsocketService.connect(
      `${this.lineCode}/${this.user.userName}`,
      EqupmentHost
    );
    this.trainClient = this.trainWebsocketService.messageSubject.subscribe(
      (data: any) => {
        this.onSubscribeTrain(data);
      }
    );
  }

  //初始化柱状图
  initChart() {
    const option: any = {
      tooltip: {
        trigger: "item",
        borderColor: "#fff",
        position: ["80%", "20%"], // 设置标签位置，位于饼图的右上方
      },
      legend: {
        left: "right",
        top: "5%",
        textStyle: {
          color: "#E2E2E2",
        },
      },
      grid: {
        top: "20%",
        left: "3%",
        right: "1%",
        bottom: "0%",
        containLabel: true,
      },
      xAxis: [
        {
          type: "category",
          axisLine: {
            lineStyle: {
              // X 轴颜色配置
              color: "#CFD8E8",
            },
          },
          data: [],
        },
      ],
      yAxis: [
        {
          axisLine: {
            lineStyle: {
              // X 轴颜色配置
              color: "#CFD8E8",
            },
          },
          name: "单位：数量",

          nameTextStyle: {
            color: "#AFD8EB",
          },
          type: "value",
          min: 0,
          splitLine: {
            lineStyle: {
              color: "rgba(144,144,144,0.5)",
            },
          },
        },
      ],
      series: [
        {
          name: "报警数量",
          data: [],
          type: "line",
          smooth: false, // 折线是否是光滑的
          itemStyle: {
            color: "#ffffff", // 点的颜色
            borderColor: "#2784FF",
          },
          lineStyle: {
            width: 3,
            color: "rgb(39, 129, 252)", // 折线的颜色
          },
        },
      ],
    };
    // 初始化折线图
    const dom: any = document.getElementById("bar-chart-container");
    this.lineChart = echarts.init(dom);
    this.setLineChart(option);
  }

  initPieChart() {
    const dom: any = document.getElementById("pie-chart-container");

    this.pieChart = echarts.init(dom);
    let option = {
      tooltip: {
        show: true,
        formatter: "{b0}: {c0}%",
        position: ["50%", "50%"],
      },
      legend: {
        show: false,
      },
      color: [
        "rgb(186, 40, 60)",
        "rgb(219, 112, 62)",
        "rgb(247, 162, 18)",
        "rgb(170, 171, 114)",
      ],
      series: [
        {
          name: "Access From",
          type: "pie",
          radius: ["68%", "83%"],
          center: ["50%", "50%"],
          avoidLabelOverlap: false,
          padAngle: 30,
          itemStyle: {
            borderRadius: 5,
          },
          label: {
            show: false,
            position: "center",
          },
          emphasis: {
            label: {
              show: true,
              fontSize: 12,
              color: "white",
              fontWeight: "bold",
            },
          },
          labelLine: {
            show: false,
          },
          data: [
            { value: this.warnLevelList[0], name: "一级报警" },
            { value: this.warnLevelList[1], name: "二级报警" },
            { value: this.warnLevelList[2], name: "三级报警" },
            { value: this.warnLevelList[0], name: "四级报警" },
          ],
        },
      ],
    };
    this.pieChart.setOption(option);
    this.setPieChartContainer(option);
  }

  //初始化折线图
  setLineChart(option: any) {
    this.lineChart.setOption(option, true);
  }

  setPieChartContainer(option: any) {
    this.pieChart.setOption(option, true);
  }

  // 视角切换
  viewingSwitch() {
    if (this.controls == this.threePerson) {
      // 切换到TourControls
      setTimeout(() => {
        this.threePerson.enabled = false; // 禁用当前控制器
        this.firstPerson.enabled = true; // 启用另一个控制器
        this.controls = this.firstPerson; // 更新当前控制器标记
      }, 100);

      this.isFirstPerson = true;
    } else {
      // 切换到OrbitControls
      setTimeout(() => {
        this.firstPerson.enabled = false; // 禁用当前控制器
        this.threePerson.enabled = true;
        this.controls = this.threePerson;
      }, 100);
      this.isFirstPerson = false;
    }
  }

  // 切换搜索类型
  changeSelect(value: any) {
    if (!value) {
      this.searchResultList = [];
      this.showSearchPlane = false;
    } else {
      this.showSearchPlane = true;
      this.searchResultList = [];

      this.equipment.map((item: any) => {
        if (item.type === this.deviceType) {
          this.searchResultList.push(item);
        }
      });
    }
  }

  jumpMoreAlarms() {
    const queryParams = { line: this.line.id };
    this.router.navigate(["/intelligent/alarm/alarm"], { queryParams });
  }

  // 切换联锁区
  changeLeftSelect(item: any, index: any) {
    this.leftSelectedIndex = index;
    this.equipment = item.list;
  }

  // 关闭搜索面板
  closeSearchPlane() {
    this.showSearchPlane = false;
    this.searchResultList = [];
    this.deviceType = "";
    this.searchValue = "";
  }

  // 搜索
  handleSearch(value: any) {
    this.showSearchPlane = true;
    this.searchResultList = [];

    // 全线搜索
    this.equipment.forEach((item: any) => {
      if (this.deviceType !== "") {
        if (item.name.includes(value) && item.type === this.deviceType) {
          this.searchResultList.push(item);
        }
      } else if (item.name.includes(value)) {
        this.searchResultList.push(item);
      }
    });
  }

  extractSignalCode(inputString: string) {
    const pattern = /信号机_(.*?):/;
    const match = inputString.match(pattern);
    return match ? match[1] : null;
  }

  // 切换选择设备
  changeRightSelect(item: any, index: any) {
    this.setDeviceStatus(item);
    // 清空高亮显示组
    this.highLightGroup.clear();
    this.selectDevice = this.extractSignalCode(item.name);

    this.deviceName = item.name;
    // 选择右侧设备查询站场图主题数据

    this.isDeviceModelShow = false;

    this.rightSelectedIndex = index;
    let p = item.mesh.position;
    let dx,
      dy,
      dz = 0;
    if (item.type === "车站") {
      dx = 0;
      dy = 40;
      dz = 100;
    } else {
      dx = item.mesh.rotation.y !== 0 ? -4 : 4;
      dy = 2.5;
    }
    gsap.to(this.app.orbitControls.object.position, {
      x: p.x + dx,
      y: p.y + dy,
      z: p.z + dz,
      duration: 0.5,
    });
    gsap.to(this.app.orbitControls.target, {
      x: p.x,
      y: p.y + 1,
      z: p.z,
      duration: 0.5,
      onComplete: () => {},
    });
  }

  //关闭设备弹窗
  onWholeLineModelChange() {
    this.isDeviceModelShow = false;
    this.deviceName = "";
  }

  // 创建文本标签
  createLabel(
    position: any,
    text: string,
    type: string,
    parentGroup?: THREE.Group
  ) {
    let showLable = false;
    let dy = 0.5,
      backgroundImageUrl = undefined || "",
      fontSize = 18,
      paddingLeft = 0,
      width = 147,
      labelName = type + "_" + text,
      height = 60,
      paddingTop = 5;

    if (type == "信号机") {
      dy = 2.25;
      const displayNames = text.split(":");

      if (displayNames.length > 1) {
        labelName = type + "_" + displayNames[0];
        text = displayNames[1];
      } else {
        labelName = type + "_" + displayNames[0];
        text = displayNames[0];
      }
    }

    if (type == "车辆") {
      dy = 4;
      paddingTop = 15;
      labelName = "车辆" + text;
      showLable = true;
    }

    backgroundImageUrl = "/assets/three/images/icon/" + type + ".png";
    paddingLeft = 15;

    if (!parentGroup) {
      parentGroup = this.textBoard;
    }
    let dynamicTextSprite = new DynamicTextSprite(
      parentGroup,
      [text],
      [position.x, position.y + dy, position.z],
      false,
      {
        backgroundImageUrl,
        backgroundColor: "#00000000",
        paddingLeft,
        width,
        height,
        fontSize,
        paddingTop,
        labelName,
        showLable,
      }
    );
  }

  // 设置设备状态
  setDeviceStatus(deviceData: any) {
    const name = deviceData.name.split("_");

    const userData = deviceData.mesh.userData as ModelUserData;

    if (this.globalDeviceStatus[deviceData.code]) {
      //用户据判断该显示的状态
      if (name[0] === "信号机") {
        const device = this.globalDeviceStatus[deviceData.code];

        if (device.itemValue) {
          const status = this.judgeSignalDisplay(device.itemValue);

          applyNormalDefaultStateSetting(
            deviceData.mesh,
            this.deviceStateAspects["Ditie_XinHaoJi"],
            [
              {
                aspectName: "黄灯",
                stateValue: status.黄灯,
              },
              {
                aspectName: "绿灯",
                stateValue: status.绿灯,
              },
              {
                aspectName: "红灯",
                stateValue: status.红灯,
              },
            ]
          );
        }
        highLightTheModel(
          this.deviceBoundingBox[userData.code]?.model,
          device.itemValue?._error_
        );
      } else if (name[0] === "转辙机") {
        const device = this.globalDeviceStatus[name[1]];
        if(device&&device.itemValue){
          highLightTheModel(
            this.deviceBoundingBox[userData.code]?.model,
            device.itemValue?._error_
          );
        }
      } else if (name[0] === "道岔") {
        // 模拟效果
        const device = this.globalDeviceStatus[name[1]];
        console.log('device',device);
        if(device&&device.itemValue){

        const DW = device.itemValue?.DW == "1" ? "定位" : "反位";
        setTimeout(() => {
          applyNormalDefaultStateSetting(
            deviceData.mesh,
            this.deviceStateAspects["道岔-Ditie_DC_01"],
            [
              {
                aspectName: "方向",
                stateValue: DW,
              },
            ]
          );
        }, 1500);

        highLightTheModel(
          this.deviceBoundingBox[userData.code]?.model,
          device.itemValue?._error_
        );
      }
      }
    }
  }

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
    }, 250);
  }

  // 判断信号机显示
  judgeSignalDisplay(deviceData: any) {
    const deviceStatus = {
      红灯: "",
      绿灯: "",
      黄灯: "",
    };
    if (deviceData.HD == "1") {
      deviceStatus.红灯 = "开";
    } else {
      deviceStatus.红灯 = "关";
    }
    if (deviceData.LD == "1") {
      deviceStatus.绿灯 = "开";
    } else {
      deviceStatus.绿灯 = "关";
    }
    if (deviceData.HD1 == "1") {
      deviceStatus.黄灯 = "开";
    } else {
      deviceStatus.黄灯 = "关";
    }
    return deviceStatus;
  }

  // 回到初始坐标 获取相机坐标---------------------------------------------------------------
  backToInitPosition() {
    // const cameraInfo = getCameraPositionAndDirection(this.app.orbitControls);
    // console.log('相机位置：', cameraInfo.position);
    // console.log('相机朝向：', cameraInfo.direction);

    gsap.to(this.app.orbitControls.target, {
      x: this.initalTargetPosition.x | 0,
      y: this.initalTargetPosition.y | 0,
      z: this.initalTargetPosition.z | 0,
      duration: 0.5,
    });

    gsap.to(this.app.orbitControls.object.position, {
      x: this.initalPosition.x | 0,
      y: this.initalPosition.y | 26.3,
      z: this.initalPosition.z | 0,
      duration: 0.5,
    });
  }

  onMouseDownBind = this.onMouseDown.bind(this);

  // 鼠标按下事件
  onMouseDown(event: MouseEvent) {
    // 点击屏幕创建一个向量
    let vector2 = new THREE.Vector2(
      (event.offsetX / this.container.clientWidth) * 2 - 1,
      -(event.offsetY / this.container.clientHeight) * 2 + 1
    );
    let raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(vector2, this.app.camera);
    // 识别所有模型，避免错误点击跳转
    let intersects = raycaster.intersectObject(this.app.scene, true);
    if (intersects.length) {
      const object = intersects[0].object;

      // 如果是sprite则执行相应逻辑
      if (object instanceof THREE.Sprite && object.name !== "公里标") {
        if (object.visible == true && !object.name.includes("车辆")) {
          if (this.isDeviceModelShow) {
            this.onWholeLineModelChange();
            this.changeDetectorRef.markForCheck();
            this.changeDetectorRef.detectChanges();
          }

          this.deviceName = object.name;
          this.isDeviceModelShow = true;
          setTimeout(() => {
            this.wholeLineModelComponent.requestDeviceData();
          });
        }
      }
    }
  }

  // 跳转至车载场景
  jumpTrainScene() {
    this.router.navigate(["/monitoring/scene/train"], {
      queryParams: {
        lineId: this.line.id,
        code: this.currentViewTrain.replace("Train", "T"),
      },
    });
    document.body.style.cursor = "default";
  }

  //  调用报警列表更多组件
  moreAlarmItemClick() {
    this.ngModal
      .create(
        AlarmItemComponent,
        {
          lineId: this.line.id,
          sectionId: this.sectionId,
          action: "edit",
        },
        { size: 1080 }
      )
      .subscribe((res) => {});
  }

  // 返回上一级路由
  goBack() {
    this.location.back();
  }

  removeAllDOM() {
    const pageElement = this.page?.nativeElement;
    pageElement.removeChild(this.container);
    if (pageElement) {
      while (pageElement.firstChild) {
        pageElement.removeChild(pageElement.firstChild);
      }
    }
  }

  // 调用二维组件报警处理
  onDealAlarm(item) {
    this.cardAlarmItems = item;
    this.isAlarmDetailShow = true;
  }

  onDeviceStatusChange() {
    this.isAlarmDetailShow = false;
    this.cardAlarmItems = {};
  }

  // 渲染场景
  render() {
    this.app.render();
  }

  // 窗口变化监听
  @HostListener("window:resize", ["$event"])
  onWindowResize(event: Event) {
    // 在窗口大小变化时更新渲染
    this.app.onWindowResize();
    this.pieChart.resize();
    this.lineChart.resize();
  }

  animate() {
    this.lastRaf = requestAnimationFrame(() => {
      this.animate();
      if (this.sceneLoaded == false) return;
      // 保持弹窗与模型位置同步
      if (this.app.orbitControls.enabled) {
        this.app.orbitControls.update();
      }

      this.render();

      if (this.controls) this.controls.update();

      if (this.app.camera.position.y < 0.5) {
        this.app.camera.position.y = 0.5;
      }
    });
  }

  // 组件卸载
  ngOnDestroy() {
    if (this.app) {
      this.app.dispose();
      cancelAnimationFrame(this.lastRaf);
      this.container.removeChild(this.app.renderer.domElement);
      this.removeAllDOM();
    }

    if (this.socketClient) this.socketClient.unsubscribe();

    if (this.timer) clearInterval(this.timer);

    if (this.trainClient) this.trainClient.unsubscribe();
    if (this.crrcWebsocketService) this.crrcWebsocketService.closeWebsocket();
    if (this.trainWebsocketService) this.trainWebsocketService.closeWebsocket();
    this.timerAnims.forEach((timeAnim: any) => {
      clearInterval(timeAnim.timeNo);
    });
  }
}

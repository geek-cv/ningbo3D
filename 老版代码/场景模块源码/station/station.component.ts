import {
  Component,
  OnInit,
  OnDestroy,
  AfterViewInit,
  Renderer2,
  ViewChild,
  HostListener,
  ElementRef,
  ChangeDetectorRef,
} from "@angular/core";
import * as echarts from "echarts";
import { Router, NavigationExtras, ActivatedRoute } from "@angular/router";
import { Location } from "@angular/common";
import * as THREE from "three";
import { CrrcWebsocketService } from "@shared/services/http-services/crrc-websocket.service";

import { EqupmentHost } from "@shared/services/http-services/crrc-api-prefix";
import { startSimPositioning } from "../scripts/three/positioning";
import TourControls from "../scripts/three/TourControls";
import {
  getCameraPositionAndDirection,
  readDeviceStatus,
  idToName,
  addSceneLight,
  cloneObject,
  loadModel2,
  applyModelTextState,
  applyNormalDefaultStateSetting,
  flyCameraToFront,
  modifyCacheState,
  findModelRootNode,
  isCache,
} from "../scripts/three/utils/index";

import App from "../scripts/three/App";
import gsap from "gsap";
import { StateAspect, SceneJson, ModelInfo } from "../scripts/three/utils/type";
import { MonitoringService } from "../../services/monitoring.service";
import { AlarmItem, StationCenter, ChildPanel } from "./type";
import { CrrcUser } from "@shared/models/crrc-user";
import { ModalHelper } from "@delon/theme";
import { MonitoringWholeLineModelComponent } from "../component/whole-line-model/whole-line-model.component";
import { AlarmItemComponent } from "../../../..//layout/default/header/components/warning/alarm-item.component";
import { DEFAULT_THEME_TYPE } from "@shared/constants/base-constants";
import { NzMessageService } from "ng-zorro-antd/message";

import { config } from "./config";

import {
  calculateMousePosition,
  createRaycaster,
  getIntersectedObject,
} from "../wholeLine/index";

@Component({
  selector: "app-station",
  templateUrl: "./station.component.html",
  styleUrls: ["./station.component.scss"],
})
export class MonitoringSceneStationComponent
  implements AfterViewInit, OnInit, OnDestroy {
  @ViewChild(MonitoringWholeLineModelComponent)
  wholeLineModelComponent: MonitoringWholeLineModelComponent;
  private trainWebsocketService: CrrcWebsocketService;
  themeId: string = "";
  trainClient: any;
  app!: App;
  alarmCard: [] = [];
  PLcontrol: any = null;
  timer: any = null;
  timer1: any = null;
  timer2: any = null;
  container!: HTMLElement; // 界面容器
  lastRaf = -1; // 上一个渲染动画的句柄
  modelGroup: THREE.Group = new THREE.Group(); // 模型组
  boxList: any = []; // 模型列表
  modelNameArray: { id: string; name: string }[] = []; // id名称对照
  device: {
    name: string;
    stateAspects: StateAspect[];
  }[] = []; // 模型状态数据

  posSegments: any; // 区段数据
  doorStateAspects: any = {};
  isDeviceModelShow: boolean = false;

  upTrainNumber: string = ""; // 当前上行在站车次
  downTrainNumber: string = "";// 当前下行在站车次

  deviceName: string = "";
  stationId: string = "";
  currentPage: number = 1;
  trainPositionData = {};
  box: THREE.Box3 = new THREE.Box3();
  currentStationModel: any = null;
  currentStationName: string = "";
  currentStationCode: string = "";
  currentStationPosition: [number, number, number] = [0, 0, 0]
  selectedBtn: number = 1;
  selectIndex: number = -1;
  warnLevelList: any = ["-", "-", "-", "-"];
  stationCenter: StationCenter[] = []; // 车站场景包围盒中心点
  raycaster = new THREE.Raycaster(); // 光线投掷器
  isDownPlayAnimation: boolean = false;
  isUpPlayAnimation: boolean = false;
  allStationPosition: {
    stationName: string;
    position: [number, number, number];
  }[] = [];

  btnList: any = [
    {
      name: "ESB",
      position: [0, 0, 0],
      target: [0, 0, 0],
    },
    {
      name: "站台门",
      position: [0, 0, 0],
      target: [0, 0, 0],
    },
  ];

  cardAlarmItems = {};
  isAlarmDetailShow: boolean = false;
  allLineStations: any = []; // 存储全线站点
  sceneLoaded = false;
  percent = 0;
  line: any = {};
  currentSectionId: string = "";
  upTrainModel!: THREE.Object3D;
  downTrainModel!: THREE.Object3D;
  segmentMap: {
    [segment: string]: {
      center: number;
      stationPos: number;
      stationName: string;
    };
  } = {};

  alarms: any = [];
  lineChart: any = null;
  pieChart: any = null;

  @ViewChild("page", { static: true }) page?: ElementRef;
  private user: CrrcUser;

  constructor(
    private renderer: Renderer2,
    public router: Router,
    public route: ActivatedRoute,
    private location: Location,
    private service: MonitoringService,
    private message: NzMessageService,
    private ngModal: ModalHelper,
    private changeDetectorRef: ChangeDetectorRef
  ) {
    this.user = CrrcUser.shareInstance(CrrcUser);
    const topicInfo = this.user.getTopicInfoByType(
      "B",
      DEFAULT_THEME_TYPE.ZCT,
      this.user.currentLine
    );
    this.themeId = topicInfo.id;

    this.line = this.user.findLineByCode(this.user.currentLine);

    this.trainWebsocketService = new CrrcWebsocketService();
    this.route.queryParams.subscribe((params) => {
      try {
        if (params["code"]) {
          this.currentStationCode = params["code"];
        }
        if (params["position"]) {
          const [x, y, z] = params["position"].split(",").map(Number);
          this.currentStationPosition = [x, y, z]
        }
      } catch (error) {
        console.log("加载失败：" + (error as Error).message);
      }
    });
  }

  selectedValue: string = "";
  oldSelectedValue: string = "";

  onChangeSelect(index: any) {
    this.selectedBtn = index;
    this.selectIndex = -1;
  }

  onChangeSelectItem(item: any, index: any, index2: any) {
    this.selectIndex = index + index2;
    if (item.name === "ESB") {
      let mesh = this.currentStationModel.children.find((child: any) => {
        if (index2 == 1) {
          return child.userData.name == "上行站台_ESB";
        } else {
          return child.userData.name == "下行站台_ESB";
        }
      });
      if (mesh) flyCameraToFront(this.app.camera, mesh, 1);
    } else {
      const pi = index2 == 3 ? 0 : Math.PI;

      this.setCameraPosition(pi);
    }
  }

  switchScene(label: string) {
    if (this.oldSelectedValue == label) return;

    setTimeout(() => {
      let station = this.allLineStations.find((item: any) => {
        return item.label == label;
      });

      if (station.mesh == undefined) {
        this.message.warning("暂无场景数据");
        this.selectedValue = this.oldSelectedValue;
        return;
      }

      this.oldSelectedValue = label;

      this.upTrainNumber = ''
      this.downTrainNumber = ''

      this.currentPage = 1;
      this.isDeviceModelShow = false;
      this.currentStationModel = station.mesh;
      this.currentSectionId = station.sectionId;
      this.stationId = station.stationId;
      this.setCameraPosition(0, 0);
      this.PLcontrol.models = [this.currentStationModel];
      this.getAlarmListData();
    });
  }

  // 加载场景数据
  async requestSceneData(item: string) {
    try {
      const sceneData = (await this.fetchSceneData(item)) as SceneJson;
      const stationGroup = this.createStationGroup(sceneData);
      this.modelGroup.add(stationGroup);
      await this.processSceneModels(sceneData, stationGroup);
    } catch (error) {
      console.error(error);
    }
  }

  // 获取场景数据
  async fetchSceneData(item: string): Promise<any> {
    const resp = await fetch(item, {
      method: "GET",
    });
    return resp.json();
  }

  // 创建车站组
  createStationGroup(data: any) {
    const stationGroup = new THREE.Group();
    stationGroup.name = data.name;
    this.modelGroup.add(stationGroup);

    // 按照每个车站进行分组
    this.stationCenter.push({
      center: data.boundingBox.center,
      name: data.name,
      modelGroup: stationGroup,
    });
    return stationGroup;
  }

  // 处理场景模型
  async processSceneModels(data: SceneJson, stationGroup: THREE.Group) {
    for await (const model of data.models) {
      let device, modelName;
      if (model.modelId !== "GROUP") {
        modelName = idToName(model.modelId, this.modelNameArray);
        device = await readDeviceStatus(modelName);
      } else {
        modelName = model.modelId;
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

      switch (modelName) {
        case config.sceneModelName.trainName:
          this.downTrainModel = nodeLevel1;
          break;
      }

      if (
        model.name.includes(config.sceneModelName.stationName) &&
        !model.name.includes(config.sceneModelName.placeholder)
      ) {
        this.allStationPosition.push({
          stationName: model.code,
          position: model.position,
        });
      }

      // 记录车站数据
      if (device?.name === config.sceneModelName.Station) {
        this.handleStationData(model, nodeLevel1);
      }

      for await (const childModel of model.children) {
        const childName = idToName(childModel.modelId, this.modelNameArray);
        const board = await loadModel2(
          childName,
          childModel.name,
          childModel.code,
          nodeLevel1,
          childModel.position,
          childModel.rotation,
          childModel.scale,
          model.visible,
          model.code
        );

        await this.handleDeviceStatusAndApplyStates(
          childName,
          board,
          childModel
        );
      }
    }
  }

  handleStationData(model: ModelInfo, mesh: THREE.Object3D) {
    if (
      this.currentStationModel == null &&
      model.name.includes(this.currentStationName)
    ) {
      this.currentStationModel = mesh;
      this.selectedValue = model.modelId;

      this.oldSelectedValue = model.modelId;

      this.currentStationName = model.name.split("_")[1];

      // 相机视角跳转到站内
      this.setCameraPosition(0, 0);
      this.PLcontrol = new TourControls(
        this.app.scene,
        this.app.camera,
        this.app.renderer.domElement,
        [mesh],
        {
          cameraHeight: 4,
        }
      );

      // 筛选车站 sectionId
      let sta = this.allLineStations.find((item: any) => {
        return item.stationName.indexOf(model.name.split("_")[1]) > -1;
      });

      this.currentSectionId = sta?.sectionId;
      this.stationId = sta?.stationId;

      this.getAlarmLevelData();
      this.getAlarmMonthData();
      this.getAlarmListData();
      this.timer = setInterval(() => {
        this.getAlarmLevelData();
        this.getAlarmMonthData();
        this.getAlarmListData();
      }, 30000);
    }

    const index = this.allLineStations.findIndex((item) => {
      return model.name.split("_")[1].includes(item.label);
    });

    if (index !== -1) {
      this.allLineStations[index].mesh = mesh;
    }
  }

  async handleDeviceStatusAndApplyStates(
    deviceName: string,
    node: THREE.Object3D,
    childModel: ModelInfo
  ) {
    if (
      deviceName.indexOf(config.PBM) > -1 ||
      deviceName.indexOf(config.trainDoor) > -1
    ) {
      const device = await readDeviceStatus(deviceName);
      this.doorStateAspects[deviceName] = device.stateAspects;
    }
    if (
      deviceName == config.sceneModelName.stationArrowName ||
      deviceName == config.sceneModelName.stationSignName
    ) {
      const device2 = await readDeviceStatus(deviceName);
      applyNormalDefaultStateSetting(
        node,
        device2.stateAspects,
        childModel.defaultStateSettings
      );
    }
  }

  // 回到初始视角
  setCameraPosition(rotationY: number = 0, time: number = 0.5) {
    let p = this.currentStationModel.position;

    gsap.to(this.app.camera.position, {
      x: p.x - 2,
      y: 4,
      z: p.z,
      duration: time,
    });
    gsap.to(this.app.camera.rotation, {
      x: 0,
      y: rotationY,
      z: 0,
      duration: time,
      onComplete: () => {
        this.dynamicDisplayModel();
      },
    });
  }

  // 初始化场景
  async initThree() {
    const container = document.getElementById("stationContainer");
    this.container = container!;
    this.app = new App(container!);
    addSceneLight(this.app.scene, 2.5, 2);
    this.app.orbitControls.enabled = false;
    this.app.camera.position.set(...this.currentStationPosition)
    // 模型组ddd
    this.app.scene.add(this.modelGroup);
    this.app.addBackground("pureSky", true);

    // 添加鼠标事件监听器
    this.app.renderer.domElement.addEventListener(
      "mousemove",
      this.onPointerMoveBind
    );

    this.app.renderer.domElement.addEventListener(
      "contextmenu",
      function (event) {
        event.preventDefault();
      }
    );
  }

  onPointerMoveBind = this.onPointerMove.bind(this);

  // 节流阀，减少性能消耗
  lastUpdateTime = 0;
  maxFps = 20;

  // 鼠标移动事件
  onPointerMove(event: MouseEvent) {
    if (Date.now() - this.lastUpdateTime < 1000 / this.maxFps) return;
    this.lastUpdateTime = Date.now();

    // 计算点击位置的二维向量
    let mousePosition = calculateMousePosition(event, this.container);

    // 创建射线投射器
    let raycaster = createRaycaster(mousePosition, this.app.camera);

    raycaster.setFromCamera(mousePosition, this.app.camera);

    let intersects = this.raycaster.intersectObject(this.modelGroup, true);

    if (intersects.length) {
      const object = intersects[1]?.object;
      const model = findModelRootNode(object);
      const keywords = [
        config.sceneModelName.upPlatform,
        config.sceneModelName.downPlatform,
      ];
      const isEsb = keywords.some(
        (keyword) => keyword == model?.userData["name"]
      );
      document.querySelector("body").style.cursor = isEsb ? "pointer" : "default";
    }
  }

  cameraPointSwitching(
    position: [number, number, number],
    rotation: [number, number, number]
  ) {
    gsap.to(this.app.camera.position, {
      x: position[0],
      y: position[1],
      z: position[2],
      duration: 1.5,
    });
    gsap.to(this.app.camera.rotation, {
      x: rotation[0],
      y: rotation[1],
      z: rotation[2],
      duration: 1.5,
    });
  }

  // 聚焦到物体
  onChildPanelClick(child: ChildPanel, panel: any) {
    this.cameraPointSwitching(child.position, child.target);
  }

  // 鼠标按下事件
  onMouseDown(event: MouseEvent) {
    // 点击屏幕创建一个向量
    let vector2 = new THREE.Vector2(
      (event.offsetX / this.container.clientWidth) * 2 - 1,
      -(event.offsetY / this.container.clientHeight) * 2 + 1
    );
    let raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(vector2, this.app.camera);
    // 识别车站模型
    let intersects = raycaster.intersectObject(this.currentStationModel, true);
    if (intersects.length) {
      const object = intersects[1].object;
      const model = findModelRootNode(object);
      const keywords = [
        config.sceneModelName.upPlatform,
        config.sceneModelName.downPlatform,
      ];
      const isEsb = keywords.some(
        (keyword) => keyword == model?.userData["name"]
      );
      if (isEsb) {
        this.isDeviceModelShow = true;
        this.deviceName = 'ESB_' + model.userData["code"];
        this.changeDetectorRef.markForCheck();
        this.changeDetectorRef.detectChanges();

        setTimeout(() => {
          this.wholeLineModelComponent.requestDeviceData();
        });
      }
    }
  }

  onMouseDownBind = this.onMouseDown.bind(this);

  loadData = async () => {
    const _list = await fetch("/3d/models/_list.json"); // 获取id对应表
    this.modelNameArray = await _list.json();

    const sceneList = this.allLineStations.filter((item: any) => {
      return item.jsonPath && item.jsonPath.match('.json')
    });
    let index = sceneList.indexOf(this.currentStationName);

    if (index !== -1) {
      // 移除匹配项，并将其插入到数组的第一个位置
      sceneList.splice(0, 0, sceneList.splice(index, 1)[0]);
    }

    for await (const item of sceneList) {
      await this.requestSceneData(item.jsonPath)
    }
    modifyCacheState('station');
    this.getSegmentData();

    // 添加鼠标事件监听器
    this.app.renderer.domElement.addEventListener(
      "mousedown",
      this.onMouseDownBind
    );
  };

  // 获取区段数据
  async getSegmentData() {
    const lineCode = this.line.lineCode.toLowerCase();
    this.posSegments = await this.fetchSceneData(
      `/3d/scenes/imss-${lineCode}/区段数据/正线.json`
    );
    this.loadTrainData();
  }

  // 加载车场景
  loadTrainData() {
    const lineCode = this.line.lineCode.toLowerCase();
    // 需要单独加载车载场景
    this.requestSceneData(
      `/3d/scenes/imss-${lineCode}/车载场景/车载场景.json`
    ).then(() => {
      this.upTrainModel = cloneObject(this.downTrainModel, false);
      this.app.scene.add(this.upTrainModel);
      this.filtersSegmentData();
      this.getTrainDatas();
    });

  }

  // 获取所有站点数据
  async getAllStationData() {
    this.service
      .queryStationList({ lineId: this.line.id, stationTypes: ["JZZ", "PTZ"] })
      .subscribe((data) => {
        data.forEach((item: any) => {
          const name = item.stationName.replace("站", "");
          if (this.currentStationCode == item.stationCode)
            this.currentStationName = name;
          this.allLineStations.push({
            label: name,
            value: name,
            mesh: undefined,
            jsonPath: item.jsonPath,
            stationName: item.stationName,
            sectionId: item.sectionId,
            stationId: item.id,
            stationCode: item.stationCode,
          });
        });
        this.loadData();
      });
  }

  // 获取左侧图表数据
  async getAlarmMonthData() {
    this.service
      .QueryalarmCountPerMonth({
        lineId: this.line.id,
        stationId: this.stationId,
      })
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

  // 获取报警数据
  getAlarmListData() {
    this.service
      .QueryMonitorAlarmData({
        pageNo: this.currentPage - 1,
        pageSize: 10,
        query: {
          lineId: this.line.id,
          sectionId: this.currentSectionId,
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
        this.changeDetectorRef.detectChanges();
      });
  }

  // 调用二维组件报警处理
  onDealAlarm(item: any) {
    this.cardAlarmItems = item;
    this.isAlarmDetailShow = true;
  }

  // 获取告警等级数据
  async getAlarmLevelData() {
    this.service
      .QueryalarmCountPerStation({
        lineId: this.line.id,
        stationId: this.stationId,
      })
      .subscribe((data) => {
        if (data.length) {
          data.forEach((item: any) => {
            this.warnLevelList[Number(item.name) - 1] = item.value;
          });
          this.initPieChart();
        }
      });
  }

  // 获取所有列车位置
  getTrainDatas() {
    this.service
      .getTrainDatas({ lineId: this.line.id })
      .subscribe((data: any) => {
        console.log('this.data', data);
        for (let t in data) {
          const trainPos = data[t].reduce((result, item) => {
            result[item.pointCode] = item.jumpValue;
            return result;
          }, {});

          this.trainPositionData[t] = {
            segmentCode: trainPos.WZLXYXBSW == "1" ? (trainPos.WLQDMC + "A") : trainPos.LJFQ,
            offset: trainPos.LJFQWZPY,
            direction: trainPos.direction,
          };

        }
        // console.log('this.segmentMap', this.segmentMap);
        // console.log('this.currentStationModel', this.currentStationModel);

        for (let t in this.trainPositionData) {
          let segmentCode = this.trainPositionData[t].segmentCode
          let direction = this.trainPositionData[t].direction
          if (segmentCode) {
            const segment = segmentCode.replace(/.$/, "");
            const currentStationName = this.currentStationModel.userData["code"];
            if (this.segmentMap[segment] && this.segmentMap[segment].stationName == currentStationName) {
              console.log('车' + t + '在当前站');

              const station = this.allLineStations.find((item: any) => {
                return currentStationName.includes(item.label);
              });

              //记录当前在站车次号
              if (direction == "1") {
                this.upTrainNumber = t
              } else {
                this.downTrainNumber = t
              }
              this.enterTheStationAnimations(
                station,
                direction
              );
            }
          }
        };

        setTimeout(() => {
          this.initStompTrainService();
        }, 500);
      });
  }

  // 列车位置增量订阅
  initStompTrainService() {
    this.trainWebsocketService.message = {
      type: "subscribe",
      lineCode: [this.line.lineCode],
      modelCode: ["TRAIN"],
    };
    this.trainWebsocketService.connect(
      `${this.line.lineCode}/${this.user.userName}`,
      EqupmentHost
    );
    this.trainClient = this.trainWebsocketService.messageSubject.subscribe(
      (data: any) => {
        this.onSubscribeTrain(data);
      }
    );
  }

  onSubscribeTrain(data: any) {
    let result = JSON.parse(data.data);
    const keys = Object.keys(result);

    if (keys.length > Object.keys(this.trainPositionData).length / 2) {
      // 处理数据
      keys.map((key) => {
        const arr = result[key];
        const trainPos = arr.reduce((result, item) => {
          result[item.pointCode] = item.jumpValue;
          return result;
        }, {});
        this.trainPositionData[key] = {
          segmentCode: trainPos.WZLXYXBSW == "1" ? (trainPos.WLQDMC + "A") : trainPos.LJFQ,
          offset: trainPos.LJFQWZPY,
          direction: trainPos.direction,
        };
      })

      const currentStationName = this.currentStationModel.userData["code"];

      // 判断是否有车进站
      for (let t in this.trainPositionData) {
        let segmentCode = this.trainPositionData[t].segmentCode
        let direction = this.trainPositionData[t].direction
        if (segmentCode) {
          const segment = segmentCode.replace(/.$/, "");
          const station = this.allLineStations.find((item: any) => {
            return currentStationName.includes(item.label);
          });
          // 看车辆是不是在车站区段内并且在当前车站
          if (this.segmentMap[segment] && this.segmentMap[segment].stationName == currentStationName) {
            console.log('到站', t,segment);
            //当前车不在站内
            if (this.upTrainNumber !== t && this.downTrainNumber !== t) {
              //记录当前在站车次号
              if (direction == "1") {
                this.upTrainNumber = t
              } else {
                this.downTrainNumber = t
              }
              console.log('进站', t,segment);
              //进站动画
              this.enterTheStationAnimations(
                station,
                direction
              );
            }
          } else if (this.upTrainNumber == t || this.downTrainNumber == t) {//  判断之前是否已进站
            //重置车次号
            if (direction == "1") {
              this.upTrainNumber = ''
            } else {
              this.downTrainNumber = ''
            }
            console.log('出站', t,segment);
            // 出站动画
            this.leaveTheStationAnimations(station, direction)
          }
        };
      }
    }

  }

  ngOnInit() {
    this.getAllStationData();
  }

  ngAfterViewInit() {
    this.initThree();
    this.animate();

    this.initChart();
    if (!isCache.station) {
      this.loadingAnimate();
    } else {
      this.sceneLoaded = true;
    }
  }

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
    const dom: any = document.getElementById("line-chart-container");
    this.lineChart = echarts.init(dom);
    this.setLineChart(option);
  }

  initPieChart() {
    const dom: any = document.getElementById("pie-chart-container");
    if (!dom) return;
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

  // 动态显示模型
  dynamicDisplayModel() {
    this.calculateDistance();

    const stationIndex = this.stationCenter.findIndex(
      (item) => item.name == config.trainScene
    );

    // 只过滤出车载场景与另一个排序靠前的站
    this.stationCenter.forEach((item, index) => {
      if (stationIndex <= 2) {
        if (index <= 1) {
          item.modelGroup.visible = true;
        } else {
          item.modelGroup.visible = false;
        }
      } else {
        if (index == stationIndex || index <= 1) {
          item.modelGroup.visible = true;
        } else {
          item.modelGroup.visible = false;
        }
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

  //初始化折线图
  setLineChart(option: any) {
    this.lineChart.setOption(option, true);
  }

  setPieChartContainer(option: any) {
    this.pieChart.setOption(option, true);
  }

  onDeviceStatusChange() {
    this.isAlarmDetailShow = false;
    this.cardAlarmItems = {};
  }

  // 加载过度
  loadingAnimate() {
    const target = 100;
    const interval = setInterval(() => {
      // 每次增加 1
      this.percent += 4;

      // 检查是否达到了目标
      if (this.percent == target) {
        clearInterval(interval);
        this.sceneLoaded = true;
      }
    }, 100);
  }

  //关闭设备弹窗
  onWholeLineModelChange() {
    this.isDeviceModelShow = false;
    this.deviceName = "";
  }

  // 过滤区段数据
  filtersSegmentData() {
    const arr: { segment: string; center: number }[] = [];
    this.posSegments.forEach((item) => {
      const x = (item.start[0] + item.end[0]) / 2;
      arr.push({ segment: item.code, center: x });
    });

    arr.sort((a, b) => a.center - b.center);

    this.allStationPosition.forEach((node: any) => {
      if (node.name !== config.trainScene) {
        const result = this.findTheApproximation(arr, node.position[0]);
        result.forEach((item: any) => {
          const segment = item.segment.replace(/.$/, "");
          this.segmentMap[segment] = {
            center: item.center,
            stationPos: node.position[0],
            stationName: node.stationName,
          };
        });
      }
    });
  }

  // 查找离当前车站最近的最近的两个逻辑区段
  findTheApproximation(
    arr: { segment: string; center: number }[],
    num: number
  ) {
    let index = 0;
    let old_value = Number.MAX_VALUE; // 保存差值绝对值，默认为最大数值
    for (var i = 0; i < arr.length; i++) {
      const new_value = Math.abs(arr[i].center - num); // 新差值
      if (new_value <= old_value) {
        if (new_value === old_value && arr[i] < arr[index]) {
          continue;
        }
        index = i;
        old_value = new_value;
      }
    }
    const newArr: any = [];
    newArr.push(arr[index]);
    const value1 = arr[index - 1]?.center;
    const value2 = arr[index + 1]?.center;
    Math.abs(num - value1) < Math.abs(num - value2)
      ? newArr.push(arr[index - 1])
      : newArr.push(arr[index + 1]);

    return newArr; // 返回最接近的数值
  }

  // 进站动画
  enterTheStationAnimations(station: any, direction: string) {
    const stationModel = station.mesh;
    let trainModel: THREE.Object3D;
    // console.log('stationModel', stationModel);

    // 1上行 
    trainModel = direction == "1" ? this.upTrainModel : this.downTrainModel;
    // console.log('trainModel', trainModel);

    const position = stationModel.position;
    const positionX = direction == "1" ? position.x - 160 : position.x + 160;
    const positionZ = direction == "1" ? 7.57 : -7.57;

    trainModel.position.set(positionX, 0, positionZ);

    gsap.to(trainModel.position, {
      x: position.x - 0.75,
      ease: "Power2.easeOut",
      duration: 7,
      onComplete: () => {
        setTimeout(() => {
          this.openTrainDoorAnimation(trainModel, stationModel, direction);
        }, 1000);
      },
    });
  }

  // 出站动画
  leaveTheStationAnimations(station: any, direction: string) {
    const stationModel = station.mesh;
    let trainModel: THREE.Object3D;
    // 1上行 
    trainModel = direction == "1" ? this.upTrainModel : this.downTrainModel;

    // 关闭屏蔽门
    stationModel.children.forEach((item: any) => {
      let key = item.userData.name;
      if (key === config.sceneModelName.psdUpName && direction == "1") {
        applyNormalDefaultStateSetting(item, this.doorStateAspects[key], [
          {
            aspectName: config.switch,
            stateValue: config.OFF,
          },
        ]);
      }
      if (key === config.sceneModelName.psdDownName && direction == "2") {
        applyNormalDefaultStateSetting(item, this.doorStateAspects[key], [
          {
            aspectName: config.switch,
            stateValue: config.OFF,
          },
        ]);
      }
    });
    // 关闭车门
    trainModel.children.forEach((item: any) => {
      let key = item.userData.name;
      if (key === config.sceneModelName.trainDoorLeft && direction == "1") {
        applyNormalDefaultStateSetting(item, this.doorStateAspects[key], [
          {
            aspectName: config.switch,
            stateValue: config.OFF,
          },
        ]);
      }
      if (key === config.sceneModelName.trainDoorRight && direction == "2") {
        applyNormalDefaultStateSetting(item, this.doorStateAspects[key], [
          {
            aspectName: config.switch,
            stateValue: config.OFF,
          },
        ]);
      }
    });

    setTimeout(() => {
      // 驶离动画
      const position = stationModel.position;
      const positionX = direction == "1" ? position.x + 180 : position.x - 180;
      gsap.to(trainModel.position, {
        x: positionX,
        ease: "Power1.easeIn",
        duration: 4,
        onComplete: () => {

        },
      });
    }, 1000);
  }

  // 开车门 开站台门
  openTrainDoorAnimation(
    model: THREE.Object3D,
    stationModel: THREE.Object3D,
    direction: string
  ) {
    // 打开车门
    model.children.forEach((item: any) => {
      let key = item.userData.name;
      if (key === config.sceneModelName.trainDoorLeft && direction == "1") {
        applyNormalDefaultStateSetting(item, this.doorStateAspects[key], [
          {
            aspectName: config.switch,
            stateValue: config.ON,
          },
        ]);
      }
      if (key === config.sceneModelName.trainDoorRight && direction == "2") {
        applyNormalDefaultStateSetting(item, this.doorStateAspects[key], [
          {
            aspectName: config.switch,
            stateValue: config.ON,
          },
        ]);
      }
    });
    // 打开屏蔽门
    stationModel.children.forEach((item: any) => {
      let key = item.userData.name;
      if (key === config.sceneModelName.psdUpName && direction == "1") {
        applyNormalDefaultStateSetting(item, this.doorStateAspects[key], [
          {
            aspectName: config.switch,
            stateValue: config.ON,
          },
        ]);
      }
      if (key === config.sceneModelName.psdDownName && direction == "2") {
        applyNormalDefaultStateSetting(item, this.doorStateAspects[key], [
          {
            aspectName: config.switch,
            stateValue: config.ON,
          },
        ]);
      }
    });
  }

  //  调用报警列表更多组件
  moreAlarmItemClick() {
    this.ngModal
      .create(
        AlarmItemComponent,
        {
          lineId: this.line.id,
          sectionId: this.currentSectionId,
          action: "edit",
        },
        { size: 1080 }
      )
      .subscribe((res) => { });
  }

  goBack() {
    const code = localStorage.getItem("2DCode");
    this.router.navigate(["/monitoring/station"], {
      queryParams: { code: code },
    });
  }

  animate() {
    this.lastRaf = requestAnimationFrame(() => {
      this.animate();
    });

    if (this.sceneLoaded == false) return;

    this.app.render();

    if (this.PLcontrol) {
      this.PLcontrol.update();
    }
  }

  // 窗口变化监听
  @HostListener("window:resize", ["$event"])
  onWindowResize(event: Event) {
    this.app.onWindowResize();
  }

  // 组件卸载

  removeAllDOM() {
    const pageElement = this.page?.nativeElement;
    pageElement.removeChild(this.container);
    if (pageElement) {
      while (pageElement.firstChild) {
        pageElement.removeChild(pageElement.firstChild);
      }
    }
  }

  ngOnDestroy() {
    // 在页面跳转后卸载当前页面的所有元素

    if (this.app) {
      this.app.dispose();
      cancelAnimationFrame(this.lastRaf);
      this.container.removeChild(this.app.renderer.domElement);
      this.removeAllDOM();
      clearInterval(this.timer1);
      clearInterval(this.timer2);
      this.app.renderer.domElement.removeEventListener(
        "mousedown",
        this.onMouseDownBind
      );
    }

    if (this.timer) clearInterval(this.timer);
    if (this.trainClient) this.trainClient.unsubscribe();
    if (this.trainWebsocketService) this.trainWebsocketService.closeWebsocket();
  }
}

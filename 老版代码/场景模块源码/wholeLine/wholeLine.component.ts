import {
  OnInit,
  Renderer2,
  Component,
  OnDestroy,
  ViewChild,
  ElementRef,
  HostListener,
  AfterViewInit,
  ChangeDetectorRef,
} from "@angular/core";

import gsap from "gsap";
import * as THREE from "three";
import { fromEvent } from "rxjs";
import * as echarts from "echarts";
import App from "../scripts/three/App";
import { Location } from "@angular/common";
import { throttleTime } from "rxjs/operators";
import { NzMessageService } from "ng-zorro-antd/message";
import { NzInputModule } from "ng-zorro-antd/input";
import { HtGraph } from "@shared/services/ht-services/htGraph.service";
import { Router, NavigationExtras, ActivatedRoute } from "@angular/router";
import { CrrcWebsocketService } from "@shared/services/http-services/crrc-websocket.service";
// import Stats from 'three/examples/jsm/libs/stats.module.js';

import {
  idToName,
  loadModel2,
  cloneObject,
  addSceneLight,
  returnLoadModel,
  readDeviceStatus,
  getCameraPositionAndDirection,
  applyNormalDefaultStateSetting,
  modifyCacheState,
  isCache,
} from "../scripts/three/utils/index";

import {
  calculateMousePosition,
  createRaycaster,
  getIntersectedObject,
  extractTrainPosition,
  sortTrainList,
  highLightTheModel,
} from "./index";

import {
  SceneJson,
  StateAspect,
  ChildPanel,
  ModelUserData,
  PosSegment,
  ModelInfo,
} from "./types";
import { startSimPositioning } from "../scripts/three/positioning";
import { boundingCalculator } from "../scripts/three/utils/BoundingCalculator";

import { keyBy } from "lodash";
import "maptalks/dist/maptalks.css";
import * as maptalks from "maptalks";
import { ITopic } from "@shared/types";
import { ModalHelper } from "@delon/theme";

import { CardMap, ModelData } from "../room/types";
import { CrrcUser } from "@shared/models/crrc-user";
import GlowEffect from "../scripts/three/GlowEffect";
import MileConverter from "../scripts/three/MileConverter";
import DynamicTextSprite from "../scripts/three/DynamicTextSprite";
import { DEFAULT_THEME_TYPE } from "@shared/constants/base-constants";
import { MonitoringService } from "../../services/monitoring.service";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls";
import { EqupmentHost } from "@shared/services/http-services/crrc-api-prefix";
import { MonitoringWholeLineModelComponent } from "../component/whole-line-model/whole-line-model.component";
import { AlarmItemComponent } from "../../../..//layout/default/header/components/warning/alarm-item.component";

import { config } from "./config";
import { log } from "console";

const geometry = new THREE.BoxGeometry();

@Component({
  selector: "app-wholeLine",
  templateUrl: "./wholeLine.component.html",
  styleUrls: ["./wholeLine.component.scss"],
})
export class MonitoringSceneWholeLineComponent
  implements AfterViewInit, OnInit, OnDestroy {
  app!: App;

  // 定时器
  lastRaf = -1; // 上一个渲染动画的句柄
  timer: any = null;
  timer1: any = null;
  timer3: any = null;

  container!: HTMLElement; // 界面容器
  Map: any = null;
  @ViewChild("page", { static: true }) page?: ElementRef;

  lineCode: string = "";
  topicInfo: ITopic;
  topicCode: string = "";
  themeId: string = "";
  Line: any = {
    id: "",
  };
  line: any = {};
  private user: CrrcUser;

  // 场景数据
  trainToMap: any[] = []; // 地图定位数据
  allTrainDetails = {}; // 所有车辆当前数据
  selectTrainDetails: any = {}; // 地图当前选中车辆的信息
  mapConfig: any = {}; // 地图参数配置项
  mapRouteData: any; // 地图线路数据
  depots: any = []; // 车辆段数据

  mapLongitudeAndLatitudeData: {
    name: string;
    coord: [number, number, number];
    coordx: [number, number, number];
  }[] = []; // 地图经纬度坐标

  deviceBoundingBox: {
    [name: string]: {
      model: THREE.Mesh;
    };
  } = {}; // 报警设备包围盒

  zctData: any = []; // 存放站场图数据，用来匹配右侧联锁区id

  allStationInfoList: any[] = []; // 存放全站的json等数据地址

  lineChart: any = null; // 折线图
  pieChart: any = null; // 饼图
  alarms: any = []; // 告警列表数据
  deviceStateAspects: any = []; // 模型状态
  stationList: any = [{ name: "全线", list: [] }];
  modelNameArray: { id: string; name: string }[] = []; // id名称对照
  trainPositionData: any = {}; // 列车位置数据
  segmentCodeMap: any; // 区段映射数据
  cardAlarmItems: any = {}; // 当前项告警数据

  globalDeviceStatus: {
    [deviceName: string]: {
      itemValue: any;
      isError: boolean;
      stamp: string;
    };
  } = {}; // 所有设备最新状态

  stationCenter: {
    center: [number, number, number];
    name: string;
    modelGroup: THREE.Object3D;
  }[] = []; // 车站中心点坐标

  // 坐标
  mousePosition = { x: 0, y: 0 };
  cameraDestinationPosition: [number, number, number] = [0, 0, 0];
  cameraLookAtTarget: [number, number, number] = [0, 0, 0];

  // 输入值
  currentPage: number = 1; // 当前告警列表显示页
  mileSearchValue = "";
  mileLabel: any = null;
  currentViewTrain = "";
  searchValue: string = "";
  mileConverter: any = null;
  raycaster = new THREE.Raycaster(); // 光线投射器

  // 模型
  trainModel!: THREE.Object3D;
  box: THREE.Box3 = new THREE.Box3();
  plane: THREE.Object3D | null = null;
  selectSprite: THREE.Sprite | null = null;
  modelGroup: THREE.Group = new THREE.Group(); // 模型组
  trainModels: THREE.Group = new THREE.Group(); // 列车模型组
  highLightGroup: THREE.Group = new THREE.Group(); // 高亮组
  mileLabelGroup: THREE.Group = new THREE.Group(); // 公里标签组
  modelLabelGroup: THREE.Group = new THREE.Group(); // 模型标签组

  // 控制变量
  deviceName: string = "";
  sceneLoaded: boolean = false;
  showSearchPlane: boolean = false;
  isAlarmDetailShow: boolean = false;
  isDeviceModelShow: boolean = false;
  isTrainDetailsShow: boolean = false;
  isTrainDeviceModuleShow: boolean = false;
  isTrainDetailsModuleShow: boolean = false;

  // 下拉组件数据---------------------------------------------------------------
  deviceType: string = ""; // 设备类型
  deviceList = [
    { label: config.station, value: config.station },
    { label: config.signal, value: config.signal },
    { label: config.DC, value: config.DC },
    { label: config.ZZJ, value: config.ZZJ },
  ]; // 筛选项
  trainList: any = []; // 车辆下拉列表数据

  dmiStation = {
    trainName: "",
    speed: "",
    NextStation: "",
    Destination: "",
    serviceNum: "",
    TrainNum: "",
  };

  // 页面右侧筛选
  equipment: any = [];
  woleLineDeviceData: any = {};
  searchResultList: any = [];
  currentStation: any = null;
  leftSelectedIndex: number = 1;
  rightSelectedIndex: number = -1;

  warnLevelList: any = ["-", "-", "-", "-"];
  // 路由参数
  navigationExtras: NavigationExtras = {
    queryParams: {
      position: null,
      target: null,
    },
  };
  percent: number = 0;

  // webSocket
  private socketClient: any;
  private trainClient: any;
  private crrcWebsocketService: CrrcWebsocketService;
  private trainWebsocketService: CrrcWebsocketService;

  @ViewChild(MonitoringWholeLineModelComponent)
  wholeLineModelComponent: MonitoringWholeLineModelComponent;

  constructor(
    private message: NzMessageService,
    private renderer: Renderer2,
    private route: ActivatedRoute,
    public router: Router,
    private location: Location,
    private changeDetectorRef: ChangeDetectorRef,
    private service: MonitoringService,
    private htGraphService: HtGraph,
    private ngModal: ModalHelper
  ) {
    this.user = CrrcUser.shareInstance(CrrcUser);
    this.line = this.user.findLineByCode(this.user.currentLine);
    this.topicInfo = this.user.getTopicInfoByType(
      "B",
      DEFAULT_THEME_TYPE.ZCT,
      this.user.currentLine
    );
    this.themeId = this.topicInfo.id;
    this.lineCode = this.line.lineCode;
    this.topicCode = this.topicInfo.themeCode;
    this.crrcWebsocketService = new CrrcWebsocketService();
    this.trainWebsocketService = new CrrcWebsocketService();

    this.route.queryParams.subscribe((params) => {
      try {
        const { position, target } = params;
        if (position && target) {
          const [xPos, yPos, zPos] = position.split(",").map(Number);
          const [xTarget, yTarget, zTarget] = target.split(",").map(Number);

          this.cameraDestinationPosition = [xPos, yPos, zPos];
          this.cameraLookAtTarget = [xTarget, yTarget, zTarget];
        }
      } catch (error) {
        console.log(`加载失败：${error}`);
      }
    });
  }

  // 生命周期-------------------------------------------------------------------
  ngOnInit() {
    this.getMapConfig().then(() => {
      this.getMapData();
      this.getZctData();
    });
  }

  ngAfterViewInit() {
    this.initThree();
    this.animate();
    this.initMileConverter();
    let code = this.lineCode + "_ALL_ZCT_M1";
    this.getZctAllData(code);
    this.getAllStationData();
    if (!isCache.station) {
      this.loadingAnimate();
    } else {
      this.sceneLoaded = true;
      this.requestDataMethod();
    }
  }

  // 获取地图配置项
  async getMapConfig() {
    const lineCode = this.lineCode.toLowerCase();
    const data = await this.fetchSceneData(
      `/3d/map/imss-${lineCode}/配置项.json`
    );
    const map = await this.fetchSceneData(
      `/3d/map/imss-${lineCode}/经纬度信息.json`
    );
    this.mapLongitudeAndLatitudeData = map;
    this.mapConfig = data.mapConfig;
  }

  // 场景数据对接---------------------------------------------------------------
  // 获取所有站点数据
  async getAllStationData() {
    const stationInfos: any = [];
    this.service
      .queryStationList({
        lineId: this.line.id,
        stationTypes: ["JZZ", "PTZ", "CLD", "TCC"],
      })
      .subscribe((data) => {
        data.forEach((item: any) => {
          const name = item.stationName.replace(/.$/, "");

          const lsqName = item.sectionName.replace(
            config.interlockingRegion,
            ""
          );

          const stationCode = item.stationCode.replace(/.$/, "");

          if (item.stationType == "CLD" || item.stationType == "TCC") {
            this.depots.push({
              name: item.stationName,
              jsonPath: "",
              stationCode: item.stationCode,
              lsqName: lsqName,
              code: stationCode,
            });
          } else {
            stationInfos.push({
              name: name,
              jsonPath: item.jsonPath,
              stationCode: item.stationCode,
              lsqName: lsqName,
              code: stationCode,
            });
          }
        });

        this.allStationInfoList = stationInfos;

        this.loadSceneData(stationInfos);
      });
  }

  // 获取站场图主题数据
  async getZctData() {
    this.service.queryThemeList("ZCT", this.lineCode).subscribe((data) => {
      data.forEach((item) => {
        this.zctData.push({
          id: item.id,
          name: item.themeName,
        });
      });
    });
  }

  // 获取站场图全量数据
  async getZctAllData(code: any) {
    this.service.queryAllDataGrip(code, this.lineCode).subscribe((data) => {
      data.forEach((item: any) => {
        let parsedValue;
        try {
          // 如果 item.itemValue 是字符串，则尝试解析，否则直接赋值
          parsedValue = typeof item.itemValue === 'string'
            ? JSON.parse(item.itemValue)
            : item.itemValue;
        } catch (error) {
          console.log('JSON 解析错误:', error, '原始数据:', item.itemValue);
          // 如果解析失败，可将 parsedValue 设置为 null 或空对象，根据需求决定
          parsedValue = null;
        }

        this.globalDeviceStatus[item.itemName] = {
          itemValue: parsedValue,
          isError: item.isError,
          stamp: item.stamp,
        };

        if (this.woleLineDeviceData && this.woleLineDeviceData[item.itemName]) {
          const key = item.itemName;
          this.setDeviceStatus(this.woleLineDeviceData[key]);
        }
      });
    });
  }


  // 获取所有列车位置
  getTrainDatas() {
    this.service
      .getTrainDatas({ lineId: this.line.id })
      .subscribe((data: any) => {
        for (let t in data) {
          const trainPos = extractTrainPosition(data[t]);
          console.log('列车数据', trainPos);

          this.updateTrainDetails(t, trainPos);
          this.updateTrainPositionData(t, trainPos);
        }

        // 创建列车模型和标签
        this.createTrainModels();

        // 排序列车列表
        this.trainList.sort(sortTrainList);

        // 更新地图列车位置
        this.addTrainToMap();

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
        offset: '0',
      };
    }
  }

  // 创建列车模型及标签
  createTrainModels() {
    for (let t in this.trainPositionData) {
      const model: any = cloneObject(this.trainModel, false);
      model.name = t;
      model.visible = true;
      const position = new THREE.Vector3(36, 1.5, 0);
      const name = t.replace(config.Train, "T");

      this.createLabel(position, name, config.vehicle, model);

      const backgroundImageUrl = "/assets/three/images/icon/车辆.png";
      new DynamicTextSprite(
        model,
        [name],
        [position.x, position.y + 8, position.z],
        false,
        {
          backgroundImageUrl,
          backgroundColor: "#00000000",
          paddingLeft: 0,
          width: 147,
          height: 60,
          fontSize: 18,
          paddingTop: 15,
          labelName: config.vehicle + name,
        }
      );

      this.trainModels.add(model);
      const comm = this.allTrainDetails[t].comm
      if (comm == '170') this.trainPositioning(model, this.trainPositionData[t]);
      this.trainList.push({ label: name, value: t, mesh: model });
    }
  }

  // 处理订阅的列车数据
  onSubscribeTrain(data: any) {
    let result = JSON.parse(data.data);
    const keys = Object.keys(result);

    keys.map((item) => {
      let obj = {}
      result[item].map((item2) => {
        obj[item2.pointCode] = item2.jumpValue
      })

      this.allTrainDetails[item] = { ...this.allTrainDetails[item], ...obj }
      this.updateTrainPositionData(item, obj);
      // 更新地图列车位置
      this.addTrainToMap();

      if (item !== this.currentViewTrain) {
        this.updateTrainModelPosition(item);
        // console.log('nnn', item, this.allTrainDetails[item].LJFQ, this.allTrainDetails[item].WLQDMC)
      }
    })
  }

  // 更新列车模型的位置
  updateTrainModelPosition(key: string) {
    const comm = this.allTrainDetails[key].comm
    if (comm !== '170') return
    this.trainModels.children.forEach((object) => {
      if (object.name === key) {
        this.trainPositioning(object, this.trainPositionData[key]);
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

  // 获取左侧面板的报警级别分析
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

  // 获取当前车辆运行信息
  getTrainDeviceData(trainName: string) {
    if (!this.currentViewTrain) return;

    // this.service
    //   .queryAllDataGrip(`${this.lineCode}_VOBC_${trainName}_M1`, this.lineCode)
    //   .subscribe((data) => {
    //     if (data.length > 0) {
    //       data.forEach((item) => {
    //         const itemId = item.itemId.split("-")[1];

    //         if (itemId == config.stationDmi.nextStation) {
    //           this.dmiStation.NextStation = item.itemValue;
    //         } else if (itemId == "I_Destination") {
    //           this.dmiStation.Destination = item.itemValue;
    //         } else if (itemId == "I_TrainNum") {
    //           this.dmiStation.TrainNum = item.itemValue;
    //         } else if (itemId == "I_speed") {
    //           const itemValue = JSON.parse(item.itemValue);
    //           if (itemValue) {
    //             this.dmiStation.speed = itemValue.value + "km/h";
    //           }
    //         } else if (itemId == "I_serviceNum") {
    //           this.dmiStation.serviceNum = item.itemValue;
    //         }
    //         this.dmiStation.trainName = trainName;
    //       });
    //       console.log('xxx', this.dmiStation)
    //     }
    //   });

    this.isTrainDeviceModuleShow = true;
    this.dmiStation = this.allTrainDetails[trainName]
    setTimeout(() => {
      this.updateSceneTrainModelPos();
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
      if (data.length <= 0) {
        return;
      }
      let res = JSON.parse(data.data);
      this.globalDeviceStatus[res.itemName] = {
        itemValue: JSON.parse(res.itemValue),
        isError: res.isError,
        stamp: res.stamp,
      };
      if (this.woleLineDeviceData && this.woleLineDeviceData[res.itemName]) {
        const key = res.itemName;
        this.setDeviceStatus(this.woleLineDeviceData[key]);
      }
    } catch (error) { }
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

  // 获取地图线路
  async getMapData() {
    const lineCode = this.lineCode.toLowerCase();
    this.mapRouteData = await this.fetchSceneData(
      `/3d/map/imss-${lineCode}/地图路线.json`
    );
    this.initMap();
  }

  // 获取区段数据
  async getSegmentData() {
    const lineCode = this.lineCode.toLowerCase();

    const segmentData = await this.fetchSceneData(
      `/3d/scenes/imss-${lineCode}/区段数据/正线.json`
    );
    console.log('segmentData', segmentData);
    this.segmentCodeMap = keyBy(segmentData, "code");

    this.loadTrainModel();
  }

  // 加载车辆模型
  loadTrainModel() {
    returnLoadModel(
      config.sceneModelName.trainShell,
      this.trainModels,
      (model) => {
        this.trainModel = model;
        model.visible == false;
        this.getTrainDatas();
      }
    );
  }

  //初始化折线图
  setLineChart(option: any) {
    this.lineChart.setOption(option, true);
  }

  setPieChartContainer(option: any) {
    this.pieChart.setOption(option, true);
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

    this.pieChart = echarts?.init(dom);

    let option = {
      tooltip: {
        show: true,
        formatter: "{b0}: {c0}%",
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

  // 地图上车辆运行逻辑
  addTrainToMap = () => {
    let layer = this.Map.getLayer(config.train);
    layer.clear();
    let markerArr: any = [];

    let data = this.mapLongitudeAndLatitudeData;
    // console.log('dddd', data)

    let keys = Object.keys(this.allTrainDetails)
    keys.forEach((item) => {
      let trainData = this.allTrainDetails[item]

      console.log('sss', trainData.trainName, trainData.NextStation, trainData.direction,)

      let index = data.findIndex((item1: any) => {
        return item1.name === trainData.NextStation;
      });
      if (index > -1) {
        let dy = 0
        let rotation = trainData.direction == '2' ? 0 : 180;
        // if (!this.mapConfig.isLeftToRight) {
        //   rotation += 180;
        // }
        // if (rotation == 180 || rotation == 360) {
        //   dy *= -1;
        // }
        let coord = trainData.direction == '1' ? data[index].coord : data[index].coordx

        let point = new maptalks.Marker([coord[0], coord[1]], {
          cursor: config.pointer,
          draggable: false,
          properties: {
            // 添加自定义属性，如name
            name: trainData.trainName,
          },
          symbol: {
            markerFile:
              "/assets/three/images/" +
              (!trainData._error_ ? "greenTrain.png" : "redTrain.png"),
            markerWidth: 30,
            markerHeight: 20,
            markerRotation: coord[2] + rotation,
            markerDx: 0,
            markerDy: dy,
            markerOpacity: 1,
          },
        });

        point.on("mouseenter", (e: any) => {
          let targetMarker = e.target;
          this.mousePosition.x = e.containerPoint.x;
          this.mousePosition.y = e.containerPoint.y;

          let markerName = targetMarker.getProperties().name; // Get the marker's name property
          if (markerName) {
            this.isTrainDetailsModuleShow = true;
            this.selectTrainDetails = this.allTrainDetails[markerName];
            setTimeout(() => {
              this.updateMapTrainModelPos();
            });
          }
        });

        point.on("mouseout", (e: any) => {
          this.isTrainDetailsModuleShow = false;
          this.selectTrainDetails = {};
        });

        markerArr.push(point);
      }
    });
    layer.addGeometry(markerArr);
  };

  // 初始化地图
  initMap() {
    let geojsonObject = {
      type: "FeatureCollection",
      name: "bd09",
      crs: {
        type: "name",
        properties: { name: "urn:ogc:def:crs:OGC:1.3:CRS84" },
      },
      features: this.mapRouteData.features,
    };

    const lineCode = this.lineCode.toLowerCase();

    this.Map = new maptalks.Map("Map", {
      center: this.mapConfig.center,
      zoom: this.mapConfig.zoom,
      minZoom: this.mapConfig.minZoom,
      maxZoom: this.mapConfig.maxZoom,
      maxPitch: 0,
      dragRotate: false,
      spatialReference: {
        projection: "baidu",
      },
      baseLayer: new maptalks.TileLayer("base", {
        urlTemplate: `/3d/map/imss-${lineCode}/{z}/{x}/{y}.jpg`,
        subdomains: this.mapConfig.subdomains,
      }),
      layers: [],
    });

    // 限制地图拖动区域
    let extent = new maptalks.Extent(
      this.mapConfig.extent[0],
      this.mapConfig.extent[1],
      this.mapConfig.extent[2]
    );
    this.Map.setMaxExtent(extent);
    this.Map.setZoom(13.2, { animation: false });

    let layer = new maptalks.VectorLayer("v").addTo(this.Map);

    let toGeometry = maptalks.GeoJSON.toGeometry(geojsonObject);

    new maptalks.VectorLayer(config.train).addTo(this.Map);

    // 获取线路状态数据
    this.service
      .queryAllDataGrip(this.user.currentLineTopicCode, this.lineCode)
      .subscribe((data) => {
        toGeometry.forEach((item: any) => {
          if (item.type === "LineString") {
            item.options.smoothness = 0.5;
            item.setSymbol({
              lineColor: "#b0c960",
              lineWidth: 6,
              lineJoin: "round",
              lineCap: "round",
              lineDasharray: null,
            });
          }
          if (item.type === "Point") {
            let itemStatus = data.find((item2) => {
              return item.properties.Name?.indexOf(item2.itemName) > -1;
            });
            console.log('itemStatus', itemStatus);

            // 1 红 2 橙 3 黄 4 绿
            let markerFile =
              "/assets/three/images/station" +
              ((itemStatus && itemStatus.itemValue > 0) ? itemStatus.itemValue : 5) +
              ".png";

            item.setSymbol({
              markerFile,
              markerWidth: itemStatus ? 35 : 15,
              markerHeight: itemStatus ? 35 : 15,
              markerDx: this.mapConfig.markerDx,
              markerDy: this.mapConfig.markerDy,
              markerOpacity: 1,

              textFaceName: "sans-serif",
              textName: "{Name}",
              textWeight: "bold",
              textStyle: "normal",
              textSize: 18,
              textFont: null,
              textFill: "#34495e",
              textOpacity: 1,
              textHaloFill: "#fff",
              textHaloRadius: 5,
              textWrapWidth: null,
              textWrapCharacter: "\n",
              textLineSpacing: 0,

              textDx: this.mapConfig.textDx,
              textDy: this.mapConfig.textDy,

              textHorizontalAlignment: "middle",
              textVerticalAlignment: "middle",
              textAlign: "center",
            });

            item.on("click", (e: any) => {
              let name = item.properties.Name;
              const depot = this.depots.find((item: any) => item.name == name);
              if (depot) {
                this.jumpDepotScene(depot);
                return;
              }

              let clickStation = this.stationList[0].list.find(
                (listItem: any) => {
                  return listItem.name.indexOf(name) > -1;
                }
              );
              if (clickStation) {
                this.currentStation = clickStation.mesh;
                this.setCameraPosition();
                document.getElementById("Map")!.style.display = "none";
                this.isTrainDetailsModuleShow = false;
                this.mappedData();
              } else {
                this.message.warning("场景数据正在加载中");
              }
            });
          }

          item.addTo(layer);
        });
      });
  }

  // 判断是否是跳转页面回退
  isBackwardJump() {
    if (
      this.cameraDestinationPosition.toString() == "0,0,0" &&
      this.cameraLookAtTarget.toString() == "0,0,0"
    ) {
      this.isShowAllLine("block");
    } else {
      this.router.navigate(["/monitoring/scene/wholeLine"]);
    }
  }

  // 控制地图显隐
  isShowAllLine(isShow: string) {
    this.closeAllModel();
    document.getElementById("Map")!.style.display = isShow;
  }

  // 下拉列表切换车辆逻辑
  switchTrain(item: any) {
    if (item == null) return;

    this.closeAllModel();

    // 判断当前列车是否在铁轨上面

    const segmentCode = this.trainPositionData[item]?.segmentCode;
    const comm = this.allTrainDetails[item].comm

    if (!this.segmentCodeMap[segmentCode] || comm !== "170") {
      setTimeout(() => {
        this.message.warning("列车位置不在正线铁轨区段上");
        this.currentViewTrain = "";
      });

      return;
    }

    this.currentViewTrain = item;

    if (item) {
      const object = this.trainList.find((node) => node.value == item);

      let p = object.mesh.position;
      let dx,
        dy,
        dz = 0;
      dx = object.mesh.rotation.y !== 0 ? -50 : 50;
      dy = 2.5;
      dz = 0;
      gsap.to(this.app.orbitControls.object.position, {
        x: p.x + dx,
        y: p.y + dy,
        z: p.z + dz,
        duration: 0.5,
        onComplete: () => {
          this.dynamicDisplayModel();
        },
      });

      gsap.to(this.app.orbitControls.target, {
        x: p.x,
        y: p.y + 1,
        z: p.z,
        duration: 0.5,
      });
    }
  }

  // 加载场景数据---------------------------------------------------------------
  // 加载场景数据---------------------------------------------------------------
  async requestSceneData(item: any) {
    try {
      const sceneData = await this.fetchSceneData(item.jsonPath);
      const stationGroup = this.createStationGroup(sceneData);
      this.modelGroup.add(stationGroup);


      // 查找车站所属联锁区
      let stationDevices: any = [];

      let stationItem = this.allStationInfoList.find((station: any) => {
        return sceneData.name.includes(station.name);
      });

      await this.processSceneModels(sceneData, stationGroup, stationDevices);

      if (stationItem) this.updateStationList(stationItem, stationDevices);

      this.equipment = this.stationList[0].list;

      this.stationList[0].list =
        this.stationList[0].list.concat(stationDevices);
      return Promise.resolve();

    } catch (error) {
      console.error(error);
      return Promise.reject();
    }
  }

  // 获取场景数据
  async fetchSceneData(item: string): Promise<any> {
    const resp = await fetch(item);
    return resp.json();
  }

  // 创建车站组
  createStationGroup(data: SceneJson): THREE.Group {
    const stationGroup = new THREE.Group();
    stationGroup.name = data.name;

    console.log('createStationGroup', data);

    this.stationCenter.push({
      center: data.boundingBox.center,
      name: data.name,
      modelGroup: stationGroup,
    });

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
      if (modelName.indexOf(config.XHJ) > -1) {
        this.deviceStateAspects[modelName] = device.stateAspects;
      }
      if (modelName.indexOf(config.DC) > -1) {
        this.deviceStateAspects[modelName] = device.stateAspects;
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

      // 记录车站数据
      if (device?.name === config.stationDmi.Station) {
        this.handleStationData(model, nodeLevel1);
      }

      if (model.code !== "" && model.name !== config.signalRoom) {
        let nameArr = model.name.split("_");
        stationDevices.push({
          name: model.name,
          type: nameArr[0],
          mesh: nodeLevel1,
        });

        this.createLabel(nodeLevel1.position, model.code, nameArr[0]);
      }

      if (model.code) this.createDeviceBox(model, nodeLevel1);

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
          board,
          childModel,
          stationDevices
        );
      }
    }
  }

  handleStationData(model: ModelInfo, mesh: THREE.Object3D) {
    if (this.currentStation == null) {
      this.currentStation = mesh;

      if (
        this.cameraDestinationPosition.toString() !== "0,0,0" &&
        this.cameraLookAtTarget.toString() !== "0,0,0"
      ) {
        this.app.orbitControls.object.position.set(
          ...this.cameraDestinationPosition
        );
        this.app.orbitControls.target.set(...this.cameraLookAtTarget);
      } else {
        this.setCameraPosition();
      }

      this.app.addPlane(
        65536,
        65536,
        1024,
        "blue",
        this.currentStation.position
      );
      this.plane = this.app.plane;
    }
  }

  async handleDeviceStatusAndApplyStates(
    node: THREE.Object3D,
    childModel: ModelInfo,
    stationDevices: any[]
  ) {
    let worldPosition = new THREE.Vector3();
    node.getWorldPosition(worldPosition);
    if (childModel.name == config.signalRoom) {
      this.createLabel(worldPosition, childModel.code, config.signalRoom);
    }
    if (
      childModel.code !== "" &&
      childModel.name !== config.signalRoom &&
      childModel.name !== "上行站台_ESB" &&
      childModel.name !== "下行站台_ESB"
    ) {
      stationDevices.push({
        name: childModel.name,
        type: childModel.name.split("_")[0],
        mesh: node,
      });
      let nameArr = childModel.name.split("_");
      this.createLabel(worldPosition, childModel.code, nameArr[0]);
    }

    // 隐藏车站顶部
    if (childModel.name === config.sceneModelName.stationRoof) {
      node.visible = false;
      // 隐藏车站顶部
      node.position.y += 100;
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

  // 更新车站数据
  updateStationList(stationItem: any, stationDevices: any[]) {
    const stationExists = this.stationList.some(
      (station: any) => station.name === stationItem.lsqName
    );

    if (stationExists) {
      this.stationList.forEach((station: any) => {
        if (station.name === stationItem.lsqName) {
          station.list = station.list.concat(stationDevices);
        }
      });
    } else {
      this.stationList.push({
        name: stationItem.lsqName,
        list: stationDevices,
        code: stationItem.code,
      });
    }
  }

  // 初始化公里标转换
  async initMileConverter() {
    const lineCode = this.lineCode.toLowerCase();
    let miles = await this.fetchSceneData(
      `/3d/scenes/imss-${lineCode}/公里标数据/miles.json`
    );
    console.log('sdsds', miles);

    this.mileConverter = new MileConverter(miles);
  }

  // 初始化三维场景-----------------------------------------------------------------
  async initThree() {
    const container = document.getElementById("stationContainer");
    this.container = container!;
    this.app = new App(container!);

    this.app.orbitControls.update();
    addSceneLight(this.app.scene, 2, 3);
    this.app.orbitControls.maxDistance = 300;
    this.app.orbitControls.screenSpacePanning = false;
    this.app.viewingAngleControl();
    this.app.addBackground("pureSky", true);

    // 模型组
    this.app.scene.add(this.modelGroup);
    // 临时标签组
    this.app.scene.add(this.mileLabelGroup);
    // 文字组
    this.app.scene.add(this.modelLabelGroup);
    // 高亮组
    this.app.scene.add(this.highLightGroup);
    // 列车组
    this.app.scene.add(this.trainModels);

    this.timer1 = setInterval(() => {
      this.modelLabelGroup.children.forEach((node: any) => {
        let distance = this.app.camera.position.distanceTo(node.position);
        if (
          node.name.includes(config.station) ||
          node.name.includes(config.signalRoom)
        ) {
          node.visible = distance < 300;
        } else {
          node.visible = distance < 10;
        }
      });

      this.trainModels.children.forEach((train: THREE.Object3D) => {
        let distance = this.app.camera.position.distanceTo(train.position);
        train.visible = distance < 350;

        // 先找到第一个Sprite作为初始最近的Sprite
        let nearestSprite: THREE.Sprite | null = null;

        // 遍历排序后的子对象，设置Sprite的可见性
        train.children.forEach((child: THREE.Object3D) => {
          if (child instanceof THREE.Sprite) {
            // 如果nearestSprite是null或者找到了更近的Sprite，更新nearestSprite
            if (
              !nearestSprite ||
              Math.abs(
                child.getWorldPosition(new THREE.Vector3()).y -
                this.app.camera.position.y
              ) <
              Math.abs(
                nearestSprite.getWorldPosition(new THREE.Vector3()).y -
                this.app.camera.position.y
              )
            ) {
              if (nearestSprite) {
                nearestSprite.visible = false; // 隐藏之前找到的最近Sprite
              }
              nearestSprite = child;
            } else {
              child.visible = false; // 隐藏其他Sprite
            }
          }
        });

        // // 确保最后找到的最近的Sprite是可见的
        if (nearestSprite) {
          (nearestSprite as THREE.Sprite).visible = true;
        }
      });

      if (this.mileLabel) {
        let distance = this.app.camera.position.distanceTo(
          this.mileLabel.label.position
        );
        this.mileLabel.label.visible = distance < 100;
      }
    }, 1500);

    this.app.renderer.domElement.addEventListener(
      "contextmenu",
      function (event) {
        event.preventDefault();
      }
    );

    // 添加鼠标事件监听器
    this.app.renderer.domElement.addEventListener(
      "mousedown",
      this.onMouseDownBind
    );
    // move事件
    this.app.renderer.domElement.addEventListener(
      "pointermove",
      this.onPointerMoveBind
    );

    this.setupCameraChangeHandler();
  }

  // 场景模型加载逻辑
  async loadSceneData(
    arr: {
      name: string;
      jsonPath: string;
      stationCode: string;
      lsqName: string;
      code: string;
    }[]
  ) {
    const _list = await fetch("/3d/models/_list.json");
    this.modelNameArray = await _list.json();

    const loadSceneDatas = arr.filter((item) => {
      return item.jsonPath && item.jsonPath.match('.json')
    }); // 过滤非空 jsonPath
    console.log('loadSceneDatas', loadSceneDatas);

    for await (const item of loadSceneDatas) {
      await this.requestSceneData(item);
    }
    modifyCacheState("station");

    // 所有场景加载完成后执行
    this.dynamicDisplayModel();
    this.getSegmentData();

    // 定位到跳转前位置
    if (
      this.cameraDestinationPosition.toString() !== "0,0,0" &&
      this.cameraLookAtTarget.toString() !== "0,0,0"
    ) {
      this.isShowAllLine("none");
    }
  }

  // 聚焦到车站
  clickStation(panel: any) {
    this.cameraPointSwitching(panel.position, panel.target);
  }

  // 动态显示模型
  dynamicDisplayModel() {
    this.calculateDistance();
    this.stationCenter.forEach((model, index) => {
      if (index < 3) {
        model.modelGroup.visible = true;
      } else {
        model.modelGroup.visible = false;
      }
    });
  }

  // 关闭三维列车图标弹窗
  closeTrainDeviceModule() {
    this.isTrainDeviceModuleShow = false;
    this.currentViewTrain = "";
  }

  // 根据距离进行排序
  calculateDistance() {
    this.stationCenter.sort((a, b) => {
      const distanceA = Math.abs(a.center[0] - this.app.camera.position.x);
      const distanceB = Math.abs(b.center[0] - this.app.camera.position.x);
      return distanceA - distanceB;
    });
  }

  // 列车定位到相应区段代码
  trainPositioning(model: THREE.Object3D, pos: {}) {
    startSimPositioning(model, pos, this.segmentCodeMap);
  }

  // 相机位置改变处理程序
  setupCameraChangeHandler(): void {
    const cameraChange$ = fromEvent(this.app.orbitControls, "change");
    cameraChange$
      .pipe(
        throttleTime(1000) // 设置节流时间为1秒
      )
      .subscribe(() => {
        this.dynamicDisplayModel();
      });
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
    if (type == config.station) {
      dy = 20;
      fontSize = 26;
      width = 180;
      height = 70;
      labelName = config.station + text;
      backgroundImageUrl = "/assets/three/images/icon/" + type + ".png";
      paddingTop = 17;
    } else {
      if (type == config.signal) {
        dy = 2.25;
      }

      if (type == config.signalRoom) {
        dy = 10;
        labelName = type + "_" + text;
        text = type;
      }

      if (type == config.vehicle) {
        dy = 4;
        paddingTop = 15;
        labelName = config.vehicle + text;
        showLable = true;
      }

      backgroundImageUrl = "/assets/three/images/icon/" + type + ".png";
      paddingLeft = 15;
    }

    if (!parentGroup) {
      parentGroup = this.modelLabelGroup;
    }

    let dynamicTextSprite = new DynamicTextSprite(
      parentGroup,
      [text],
      [position.x, position.y + dy, position.z],
      false,
      {
        showLable,
        backgroundImageUrl,
        backgroundColor: "#00000000",
        paddingLeft,
        width,
        height,
        fontSize,
        paddingTop,
        labelName,
      }
    );
  }

  checkIfNumber(event: KeyboardEvent) {
    // 允许退格键（keyCode 8）、左右箭头键（keyCode 37/39）和控制键（如Ctrl+C/V）
    const allowedKeys = [8, 13];
    if (allowedKeys.includes(event.keyCode)) {
      return;
    }

    // 获取当前输入框的值，并移除非数字字符
    const inputValue = event.key;

    const filteredValue = /[0-9]/;

    // 如果过滤后的值与原始值不同，说明有非数字输入，阻止默认行为（即不显示非数字）
    if (!filteredValue.test(inputValue)) {
      event.preventDefault();
      if (!this.timer3) {
        this.timer3 = setTimeout(() => {
          this.message.warning("请输入数字");
          clearTimeout(this.timer3);
          this.timer3 = null;
        }, 1000);
      }
    }
  }

  mileValueChange(event: any) {
    if (!this.mileSearchValue) this.removeMileLabel();
  }

  // 删除公里标标签
  removeMileLabel() {
    this.mileSearchValue = "";
    this.mileLabelGroup.remove(this.mileLabel.label);
    this.mileLabel = null;
  }

  zoomToMile() {
    if (this.mileSearchValue == "") {
      this.message.warning("请输入公里标");
      return;
    }

    const zone = () => {
      const number = parseInt(this.mileSearchValue);
      return number >= 0 && number <= 17563 ? true : false;
    };
    if (!zone()) {
      this.message.warning("请输入0-17563之间的公里标");
      return;
    }

    let mileToX = this.mileConverter.mileToX(this.mileSearchValue);

    if (this.mileLabel) {
      this.mileLabelGroup.remove(this.mileLabel.label);
    }

    this.mileLabel = new DynamicTextSprite(
      this.mileLabelGroup,
      [this.mileSearchValue + "公里"],
      [mileToX, 3, 9],
      false,
      {
        backgroundImageUrl: "/assets/three/images/wholeLine/mile.png",
        backgroundColor: "#00000000",
        paddingLeft: 10,
        width: 159,
        height: 126,
        fontSize: 16,
        paddingTop: 20,
        labelName: config.kilometerPost,
      }
    );

    gsap.to(this.app.orbitControls.object.position, {
      x: mileToX + 11,
      y: 5,
      z: 8.5,
      duration: 0.5,
      onComplete: () => {
        this.dynamicDisplayModel();
      },
    });
    gsap.to(this.app.orbitControls.target, {
      x: mileToX,
      y: 3,
      z: 8.5,
      duration: 0.5,
    });
  }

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
    if (this.leftSelectedIndex == 0) {
      this.stationList[0].list.forEach((item: any) => {
        if (this.deviceType !== "") {
          if (item.name.includes(value) && item.type === this.deviceType) {
            this.searchResultList.push(item);
          }
        } else if (item.name.includes(value)) {
          this.searchResultList.push(item);
        }
      });
    } else {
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
  }

  // 切换搜索类型
  changeSelect(value: any) {
    if (!value) {
      this.searchResultList = [];
      this.showSearchPlane = false;
    } else {
      this.showSearchPlane = true;
      this.searchResultList = [];
      // 全线搜索

      if (this.leftSelectedIndex == 0) {
        this.stationList[0].list.forEach((item2: any) => {
          if (item2.type === this.deviceType) {
            this.searchResultList.push(item2);
          }
        });
      } else {
        this.equipment.forEach((item: any) => {
          if (item.type === this.deviceType) {
            this.searchResultList.push(item);
          }
        });
      }
    }
  }

  updateRouteParams(orbitControls: OrbitControls) {
    const px = Math.round(orbitControls.object.position.x);
    const py = Math.round(orbitControls.object.position.y);
    const pz = Math.round(orbitControls.object.position.z);
    const tx = Math.round(orbitControls.target.x);
    const ty = Math.round(orbitControls.target.y);
    const tz = Math.round(orbitControls.target.z);
    this.navigationExtras = {
      queryParams: {
        position: px + "," + py + "," + pz,
        target: tx + "," + ty + "," + tz,
      },
    };

    this.router.navigate(
      ["/monitoring/scene/wholeLine"],
      this.navigationExtras
    );
  }

  // 切换联锁区
  changeLeftSelect(item: any, index: any) {
    this.leftSelectedIndex = index;
    this.searchValue = "";
    this.equipment = item.list;
    this.searchResultList = [];

    if (this.deviceType && this.deviceType !== "") {
      item.list.map((item: any) => {
        if (item.type == this.deviceType) {
          this.searchResultList.push(item);
        }
      });
    } else {
      this.showSearchPlane = false;
    }
  }

  // 切换选择设备
  changeRightSelect(item: any, index: any) {
    this.closeAllModel();
    // 清空高亮显示组
    this.highLightGroup.clear();
    this.deviceName = item.name;

    // 选择右侧设备查询站场图主题数据
    this.isDeviceModelShow = false;
    this.rightSelectedIndex = index;

    let worldPosition = new THREE.Vector3();
    item.mesh.getWorldPosition(worldPosition);

    let dx,
      dy,
      dz = 0;

    if (item.type === config.station) {
      dx = 0;
      dy = 40;
      dz = 100;
    } else {
      dx = this.getWorldQuaternion(item.mesh) !== 0 ? -4 : 4;
      dy = 2.5;
    }
    gsap.to(this.app.orbitControls.object.position, {
      x: worldPosition.x + dx,
      y: worldPosition.y + dy,
      z: worldPosition.z + dz,
      duration: 0.5,
      onComplete: () => {
        this.dynamicDisplayModel();
      },
    });
    gsap.to(this.app.orbitControls.target, {
      x: worldPosition.x,
      y: worldPosition.y + 1,
      z: worldPosition.z,
      duration: 0.5,
    });
  }

  // 获取到世界四元数
  getWorldQuaternion(mesh: THREE.Object3D) {
    let quaternion = new THREE.Quaternion();
    mesh.getWorldQuaternion(quaternion);
    return quaternion.y;
  }

  mappedData() {
    this.woleLineDeviceData = keyBy(this.equipment, (item: any) => {
      return item.name.replace(/^[^_]*_/, "");
    });
  }

  // 跳转车辆段场景
  jumpDepotScene(item: any, position = false) {
    this.updateRouteParams(this.app.orbitControls);
    setTimeout(() => {
      this.router.navigate(["/monitoring/scene/depot"], {
        queryParams: {
          code: item.stationCode,
        },
      });
    });
  }

  //关闭设备弹窗
  onWholeLineModelChange() {
    this.isDeviceModelShow = false;
    this.deviceName = "";
  }

  // 回到初始视角
  setCameraPosition() {
    let p = this.currentStation.position;
    gsap.to(this.app.orbitControls.object.position, {
      x: p.x,
      y: p.y + 40,
      z: p.z + 100,
      duration: 0.5,
      onComplete: () => {
        this.dynamicDisplayModel();
      },
    });
    gsap.to(this.app.orbitControls.target, {
      x: p.x,
      y: p.y,
      z: p.z,
      duration: 0.5,
    });
    this.closeAllModel();
  }

  // 相机点位切换
  cameraPointSwitching(
    position: [number, number, number],
    target: [number, number, number]
  ) {
    gsap.to(this.app.orbitControls.target, {
      x: target[0],
      y: target[1],
      z: target[2],
      duration: 0.8,
    });

    gsap.to(this.app.orbitControls.object.position, {
      x: position[0],
      y: position[1],
      z: position[2],
      duration: 0.8,
    });
  }

  // 设置设备状态
  setDeviceStatus(deviceData: any) {
    const name = deviceData?.name.split("_");
    const device = this.globalDeviceStatus[name[1]];
    const userData = deviceData.mesh.userData as ModelUserData;

    if (device) {

      //用户据判断该显示的状态
      if (name[0] === config.signal) {
        if (device.itemValue) {
          const status = this.judgeSignalDisplay(device.itemValue);
          applyNormalDefaultStateSetting(
            deviceData.mesh,
            this.deviceStateAspects[config.sceneModelName.signal],
            [
              {
                aspectName: config.apiName.HD1,
                stateValue: status.黄灯,
              },
              {
                aspectName: config.apiName.LD,
                stateValue: status.绿灯,
              },
              {
                aspectName: config.apiName.HD,
                stateValue: status.红灯,
              },
            ]
          );
        }
        highLightTheModel(
          this.deviceBoundingBox[userData.code]?.model,
          device.itemValue?._error_
        );
      } else if (name[0] === config.ZZJ) {
        highLightTheModel(
          this.deviceBoundingBox[userData.code]?.model,
          device.itemValue?._error_
        );
      } else if (name[0] === config.DC) {
        // 模拟效果
        let DW: string;
        if (device.itemValue) {
          DW =
            device.itemValue.DW == "1" ? config.apiName.DW : config.apiName.FW;
        } else {
          DW = config.apiName.DW;
        }

        applyNormalDefaultStateSetting(
          deviceData.mesh,
          this.deviceStateAspects[config.sceneModelName.dcName],
          [
            {
              aspectName: config.direction,
              stateValue: DW,
            },
          ]
        );
        highLightTheModel(
          this.deviceBoundingBox[userData.code]?.model,
          device.itemValue?._error_
        );
      }
    } else if (name[0] === config.DC) {
      applyNormalDefaultStateSetting(
        deviceData.mesh,
        this.deviceStateAspects[config.sceneModelName.dcName],
        [
          {
            aspectName: config.direction,
            stateValue: config.apiName.DW,
          },
        ]
      );
    }
  }
  onMouseDownBind = this.onMouseDown.bind(this);

  // 鼠标按下事件
  onMouseDown(event: MouseEvent) {
    // 获取相机位置信息
    // const cameraInfo = getCameraPositionAndDirection(this.app.orbitControls);

    // 计算点击位置的二维向量
    let mousePosition = calculateMousePosition(event, this.container);

    // 创建射线投射器
    let raycaster = createRaycaster(mousePosition, this.app.camera);

    // 检测射线与模型的交点
    let intersection = getIntersectedObject(raycaster, this.app.scene);

    // 当交点[0]存在时
    if (intersection) {
      this.handleIntersectedObject(intersection);
    }
  }

  // 处理交点对象
  handleIntersectedObject(object: THREE.Object3D) {
    if (
      object instanceof THREE.Sprite &&
      object.visible == true &&
      object.name !== config.kilometerPost
    ) {
      if (object.name.includes(config.station) && object.visible == true) {
        const name = object.name.replace(config.station, "");
        const code = this.allStationInfoList.find((item: any) =>
          name.includes(item.name)
        );
        this.navigateToStation(code.stationCode);
      } else if (
        object.name.includes(config.signalRoom) &&
        object.visible == true
      ) {
        const sectionCode = object.name.split("_");
        if (sectionCode[1]) this.navigateToSignalDeviceRoom(sectionCode[1]);
      } else if (
        object.name.includes(config.vehicle) &&
        object.visible == true
      ) {
        this.jumpTrainScene();
      } else {
        this.showDeviceModel(object.name);
      }
    }
  }

  navigateToStation(code: string) {
    this.updateRouteParams(this.app.orbitControls);
    setTimeout(() => {
      this.navigationExtras = {
        queryParams: {
          code: code,
          position: this.navigationExtras.queryParams.position,
        },
      };
      this.router.navigate(
        ["/monitoring/scene/station"],
        this.navigationExtras
      );
    });
  }

  navigateToSignalDeviceRoom(sectionCode: string) {
    this.updateRouteParams(this.app.orbitControls);

    setTimeout(() => {
      document.body.style.cursor = config.default;
      this.router.navigate(["/monitoring/scene/room"], {
        queryParams: {
          sectionCode: sectionCode,
        },
      });
    });
  }

  showTrainDeviceModule(name: string) {
    const trainName = name.replace("车辆T", "T");
    this.getTrainDeviceData(trainName);
  }

  showDeviceModel(name: string) {
    if (this.isDeviceModelShow) {
      this.onWholeLineModelChange();
      this.changeDetectorRef.markForCheck();
      this.changeDetectorRef.detectChanges();
    }

    this.deviceName = name;
    this.isDeviceModelShow = true;
    setTimeout(() => {
      this.wholeLineModelComponent.requestDeviceData();
    });
  }

  onPointerMoveBind = this.onPointerMove.bind(this);

  lastUpdateTime = 0;
  maxFps = 30;

  onPointerMove(event: MouseEvent) {
    if (Date.now() - this.lastUpdateTime < 1000 / this.maxFps) return;
    this.lastUpdateTime = Date.now();

    // 计算点击位置的二维向量
    let mousePosition = calculateMousePosition(event, this.container);

    // 更新坐标位置
    this.mousePosition = { x: event.offsetX, y: event.offsetY };

    // 创建射线投射器
    let raycaster = createRaycaster(mousePosition, this.app.camera);

    // 检测射线与模型的交点
    let intersection = getIntersectedObject(raycaster, this.app.scene);
    // 当交点[0]存在时
    if (intersection) {
      if (intersection instanceof THREE.Sprite) {
        if (this.selectSprite) this.selectSprite.material.color.set(0xffffff);

        if (
          intersection.name.includes(config.vehicle) &&
          intersection.visible == true
        ) {
          this.showTrainDeviceModule(intersection.name);
          this.currentViewTrain = intersection.name.replace(config.vehicle, "");
        }

        this.selectSprite = intersection;
        intersection.material.color.set(0xf5aa3b);
        document.body.style.cursor = config.pointer;
      } else {
        if (this.isTrainDeviceModuleShow) {
          this.isTrainDeviceModuleShow = false;
          this.currentViewTrain = "";
        }
        if (this.selectSprite) {
          this.selectSprite.material.color.set(0xffffff);
          document.body.style.cursor = config.default;
          this.selectSprite = null;
        }
      }
    } else {
      if (this.isTrainDeviceModuleShow) {
        this.isTrainDeviceModuleShow = false;
        this.currentViewTrain = "";
      }
      if (this.selectSprite) {
        this.selectSprite.material.color.set(0xffffff);
        document.body.style.cursor = config.default;
        this.selectSprite = null;
      }
    }
  }

  jumpTrainScene() {
    this.updateRouteParams(this.app.orbitControls);
    setTimeout(() => {
      this.router.navigate(["/monitoring/scene/train"], {
        queryParams: {
          lineId: this.line.id,
          code: this.currentViewTrain.replace(config.Train, "T"),
        },
      });
      document.body.style.cursor = config.default;
    });
  }

  // 更新地图车弹窗位置
  updateMapTrainModelPos() {
    const ref = document.getElementById("mapTrainDetail");
    if (ref) {
      ref.style.left = `${this.mousePosition.x + 20}px`;
      const top =
        this.mousePosition.y > 600
          ? this.mousePosition.y - 256
          : this.mousePosition.y;
      ref.style.top = `${top}px`;
      ref.style.display = "block";
    }
  }

  // 更新场景内车弹窗位置
  updateSceneTrainModelPos() {
    const ref = document.getElementById("sceneTrainDetail");
    if (ref) {
      ref.style.left = `${this.mousePosition.x + 20}px`;
      const top =
        this.mousePosition.y > 600
          ? this.mousePosition.y - 256
          : this.mousePosition.y;
      ref.style.top = `${top}px`;
      ref.style.display = "block";
    }
  }

  // 关闭所有弹窗模块
  closeAllModel() {
    // 关闭设备详情弹窗
    if (this.isDeviceModelShow) this.onWholeLineModelChange();
    // 关闭列车弹窗
    if (this.isTrainDeviceModuleShow) this.closeTrainDeviceModule();
  }

  closeTrainDataInfoModel() {
    this.isTrainDetailsModuleShow = false;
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

  onDealAlarm(item: any) {
    this.cardAlarmItems = item;
    this.isAlarmDetailShow = true;
  }

  onDeviceStatusChange() {
    this.isAlarmDetailShow = false;
    this.cardAlarmItems = {};
  }

  requestDataMethod() {
    this.initChart();
    this.isBackwardJump();
    this.getAlarmListData();
    this.getAlarmLevelData();
    this.getAlarmMonthData();

    this.timer = setInterval(() => {
      this.getAlarmListData();
      this.getAlarmLevelData();
      this.getAlarmMonthData();
    }, 30000);
    this.initStompService();
  }

  loadingAnimate() {
    const target = 100;
    const interval = setInterval(() => {
      // 每次增加 1
      this.percent += 1;

      // 检查是否达到了目标
      if (this.percent == target) {
        clearInterval(interval);
        this.sceneLoaded = true;
        this.requestDataMethod();
      }
    }, 36);
  }

  //  调用报警列表更多组件
  moreAlarmItemClick() {
    this.ngModal
      .create(
        AlarmItemComponent,
        {
          lineId: this.line.id,
          action: "edit",
        },
        { size: 1080 }
      )
      .subscribe((res) => { });
  }

  // 跳转更多报警
  jumpMoreAlarms() {
    const queryParams = { line: this.lineCode };
    this.router.navigate(["/intelligent/alarm/alarm"], { queryParams });
  }

  // 返回上一级路由
  goBack() {
    const code = localStorage.getItem("2DCode");

    this.router.navigate(["/monitoring/station"], {
      queryParams: { code: code },
    });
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

    if (this.plane)
      this.plane.position.x =
        Math.round(this.app.camera.position.x / 128) * 128;

    this.app.orbitControls.update();
    this.app.render();
  }

  // 组件卸载-------------------------------------------------------------------
  ngOnDestroy() {
    // 在页面跳转后卸载当前页面的所有元素
    const rootElement = document.querySelector("app-wholeLine");
    this.renderer.removeChild(document.body, rootElement);
    if (this.app) {
      this.app.dispose();
      cancelAnimationFrame(this.lastRaf);
      this.container.removeChild(this.app.renderer.domElement);
      this.removeAllDOM();
    }

    // 取消事件监听
    this.app.renderer.domElement.removeEventListener(
      "mousedown",
      this.onMouseDownBind
    );
    this.app.renderer.domElement.removeEventListener(
      "pointermove",
      this.onPointerMoveBind
    );
    if (this.timer) clearInterval(this.timer);
    if (this.timer1) clearInterval(this.timer1);
    if (this.timer3) clearTimeout(this.timer3);
    if (this.socketClient) this.socketClient.unsubscribe();
    if (this.trainClient) this.trainClient.unsubscribe();
    if (this.crrcWebsocketService) this.crrcWebsocketService.closeWebsocket();
    this.trainWebsocketService.closeWebsocket();
  }
}

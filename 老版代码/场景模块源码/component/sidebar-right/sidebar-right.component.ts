import {
  Component,
  OnInit,
  Output,
  EventEmitter,
  Input,
  OnChanges,
  ChangeDetectorRef,
  SimpleChanges,
} from "@angular/core";
import { Router } from "@angular/router";
import { MonitoringService } from "../../../services/monitoring.service";

export type CabinetAlarmCardData = {
  statusValue: string;
  id: string;
  isError: boolean;
  itemName:string
};

@Component({
  selector: "app-sidebar-right",
  templateUrl: "./sidebar-right.component.html",
  styleUrls: ["./sidebar-right.component.scss"],
})
export class MonitoringSidebarRightComponent implements OnInit, OnChanges {
  @Output() deviceNameChange = new EventEmitter<string>();
  @Output() deviceStatusListChange = new EventEmitter<string>();

  @Input() alarmCard: string[] = [];
  @Input() cabinetAlarmCardData: CabinetAlarmCardData[] = [];
  @Input() abnormalCabinetNames: string[] = [];
  @Input() cabinets: { deviceName: string; status: string }[] = [];
  @Input() pageLevel = 1;
  @Input() themeId = "";
  @Input() lineId = "";
  @Input() deviceName = "";
  @Input() lineCode: string = "";
  @Input() topicCode: string = "";
  @Input() sectionId: string = "";

  statusDetailList: any[] = [];
  selectButton: any = null;

  statusDetail = { totalNum: 0, abnormalNum: 0 };
  equipments: { name: string; status: string }[] = [];
  lastUpdateTime = 0;
  deviceStatusDetails = {
    lineName: "",
    signalSystemName: "",
    id: "",
    equipmentTypeName: "",
    modelId: "",
    orgName: "",
    equipmentTypeId: "",
    manufacturerId: "",
    productCode: "",
    productDate: "",
    warehouseId: "",
    useYearLimit: "",
    useTimesLimit: "",
    expireDays: "",
    expireTimes: "",
    useHours: "",
    useTimes: "",
  };

  constructor(
    private service: MonitoringService,
    private router: Router,
    private cdr: ChangeDetectorRef
  ) { }

  ngOnInit(): void { }

  ngOnChanges(changes: SimpleChanges) {
    if (changes["cabinets"] || changes["pageLevel"]) {
      this.handleCabinetsChange();
    }

    if (changes['abnormalCabinetNames']) {
      this.handleAbnormalCabinetChange()
    }

    if (this.pageLevel === 2) {
      this.filterAlarmData();
    }

    this.cdr.markForCheck();
  }

  private handleCabinetsChange() {
    if (this.pageLevel === 1) {
      this.equipments = []
      this.cabinets.forEach((item, index) => {
        if (item.deviceName.includes("机柜_")) {
          const itemName = item.deviceName.replace("机柜_", "");

          this.equipments[index] = {
            name: itemName,
            status: item.status,
          };
        }
      });
    }
  }

  private handleAbnormalCabinetChange() {
    this.abnormalCabinetNames.forEach((item,idx) => {
      const index = this.equipments.findIndex(obj => obj.name === item);
      if (index > -1) {
        this.equipments[index].status = "故障";
      }else{
        this.equipments[idx].status = "正常"
      }
    });
  }

  // 设备状态列表点击事件--------------------------------------------------------
  deviceStatusList(item: string) {
    this.deviceStatusListChange.emit(item);
  }

  // 机柜设备列表点击事件--------------------------------------------------------
  staticItemClick(item: string, index: any) {
    this.selectButton = index;
    this.deviceNameChange.emit(item);
  }

  // 获取设备详情数据
  requestDeviceData(deviceName: string) {
    if (deviceName.includes("机柜")) return;

    this.service
      .QueryMonitorRoomDeviceStatusData(this.themeId, deviceName)
      .subscribe((res: any) => {
        Object.assign(this.deviceStatusDetails, {
          lineName: res.lineName,
          signalSystemName: res.signalSystemName,
          id: res.id,
          equipmentTypeName: res.equipmentTypeName,
          modelId: res.modelId,
          orgName: res.orgName,
          equipmentTypeId: res.equipmentTypeName,
          manufacturerId: res.manufacturer,
          productCode: res.productCode,
          productDate: res.productDate,
          warehouseId: res.warehouseName,
          useYearLimit: res.useYearLimit,
          useTimesLimit: res.useTimesLimit,
          expireDays: res.expireDays,
          expireTimes: res.expireTimes,
          useHours: res.useHours,
          useTimes: res.useTimes,
        });
        this.cdr.markForCheck();
      });
  }

  // 过滤报警信息
  private filterAlarmData() {
    if (Date.now() - this.lastUpdateTime < 500) return;
    this.lastUpdateTime = Date.now();

    this.statusDetail.totalNum = this.cabinetAlarmCardData.length;
    this.statusDetail.abnormalNum = this.cabinetAlarmCardData.filter(
      (item) => item.statusValue === "故障"
    ).length;
    
    this.statusDetailList = this.cabinetAlarmCardData.map((item) => ({
      itemName:item.itemName,
      name: item.id,
      type: item.id.split("_")[0],
      status: item.statusValue,
    }));
    this.cdr.markForCheck();
  }

  deviceDetailsMoreJump() {
    const queryParams = { line: this.lineId };
    this.router.navigate(["/intelligent/equipment/equ-info"], { queryParams });
  }
}

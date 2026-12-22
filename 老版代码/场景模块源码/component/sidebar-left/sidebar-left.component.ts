import {
  Component,
  OnInit,
  Output,
  EventEmitter,
  Input,
  OnDestroy,
  ChangeDetectorRef,
  OnChanges,
} from "@angular/core";

import { MonitoringService } from "../../../services/monitoring.service";
import { AlarmService } from "../../../../intelligent/alarm/services/alarm.service";
import { CrrcUser } from "@shared/models/crrc-user";

import { Router } from "@angular/router";
import { map, tap } from "rxjs/operators";
import { ModalHelper } from "@delon/theme";

import { AlarmItem } from "../../scripts/three/utils/type";
import { AlarmItemComponent } from "../../../../..//layout/default/header/components/warning/alarm-item.component";

import { SimpleChanges } from "@angular/core";

type RoomEnvInfo = {
  name: string;
  temprature: string;
  humidity: string;
};

@Component({
  selector: "app-sidebar-left",
  templateUrl: "./sidebar-left.component.html",
  styleUrls: ["./sidebar-left.component.scss"],
})
export class MonitoringSidebarLeftComponent
  implements OnInit, OnChanges, OnDestroy {
  @Input() lineCode: string = "";
  @Input() topicCode: string = "";
  @Input() sectionId: string = "";
  @Input() lineId: string = "";
  @Output() deviceNameChange: EventEmitter<any> = new EventEmitter();
  @Output() dataServiceChange: EventEmitter<any> = new EventEmitter();
  @Input() environmentalMonitor = [];
  private user: CrrcUser;
  currentPage = 1;
  constructor(
    public router: Router,
    private ngModal: ModalHelper,
    private service: MonitoringService,
    private alarmService: AlarmService,
    private changeDetectorRef: ChangeDetectorRef
  ) {
    // websocket参数
    this.user = CrrcUser.shareInstance(CrrcUser);
  }
  // 告警列表-------------------------------------------------------------------

  alarms: any[] = [];

  // 告警列表点击事件-----------------------------------------------------------
  alarmItemClick(item: any) {
    this.dataServiceChange.emit(item);
  }
  // 设备列表点击事件-----------------------------------------------------------
  staticItemClick(item: string) {
    this.deviceNameChange.emit(item);
  }

  statusValue: string[] = ["一级", "二级", "三级", "四级"];

  timerAlarmRequest = -1;
  async ngOnInit() {
    this.loadAlarmData();
    this.timerAlarmRequest = window.setInterval(() => {
      this.loadAlarmData();
    }, 30000);
  }

  ngOnChanges(changes: SimpleChanges) {
    // 
    if (changes['sectionId']) {
      this.loadAlarmData();
    }
  }

  // 提取板卡编号
  extractBoardCode(monitorEqupCode: string) {
    const underscoreIndex = monitorEqupCode.indexOf("_");
    if (underscoreIndex == -1) {
      return monitorEqupCode;
    } else {
      return monitorEqupCode.substr(underscoreIndex + 1);
    }
  }


  // 获取告警列表数据
  loadAlarmData() {
    this.service
      .QueryMonitorAlarmData({
        pageNo: this.currentPage - 1,
        pageSize: 10,
        query: {
          lineId: this.lineId,
          sectionId: this.sectionId,
        },
      })
      .subscribe((res: any) => {
        res = res.content;
        if (res) {
          this.alarms = res.map((item) => {
            let { monitorEqupCode, alarmOccurTime, ...other } = item;
            return {
              monitorEqupCode: this.extractBoardCode(item.monitorEqupCode),
              data: item.alarmLatestTime.split(" ")[0] || "-",
              time: item.alarmLatestTime.split(" ")[1] || "-",
              ...other,
            };
          });
          this.changeDetectorRef.markForCheck();
          this.changeDetectorRef.detectChanges();
        }
      });
  }

  // 跳转更多报警
  jumpMoreAlarms() {
    this.ngModal
      .create(
        AlarmItemComponent,
        {
          lineId: this.lineId,
          sectionId: this.sectionId,
          action: "edit",
        },
        { size: 1080 }
      )
      .subscribe((res) => { });
  }

  ngOnDestroy() {
    if (this.timerAlarmRequest) {
      clearInterval(this.timerAlarmRequest);
    }
  }
}

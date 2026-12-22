import { Component, OnInit, Output, EventEmitter, Input } from '@angular/core';

import { MonitoringService } from '../../../services/monitoring.service';
import { Router } from '@angular/router';

@Component({
  selector: 'app-whole-line-model',
  templateUrl: './whole-line-model.component.html',
  styleUrls: ['./whole-line-model.component.scss'],
})
export class MonitoringWholeLineModelComponent implements OnInit {
  tabs: 'left' | 'right' = 'left';
  deviceType: string = '';
  deviceID: string = '';
  devieDetail = {
    equipmentTypeName: "",
    id: "",
    orgName: "",
    manufacturer: "",
    signalSystemName: "",
    equipmentName: "",
    modelId: ''
  }
  deviceMonitor = []
  constructor(
    private service: MonitoringService,
    private router: Router,
  ) { }
  @Output() wholeLineModelChange: EventEmitter<any> = new EventEmitter();
  @Input() deviceName: string = '';
  @Input() themeId: string = '';
  @Input() lineId: string = '';

  ngOnInit(): void {
    this.deviceType = this.deviceName.split('_')[0];
    this.deviceID = this.deviceName.split('_')[1];
  }

  clickToggleTabs(value: 'left' | 'right') {
    this.tabs = value;
  }

  onCloseModel() {
    this.wholeLineModelChange.emit('closeModel');
  }

  // 获取设备详情数据
  async requestDeviceData() {
    let name: string
    if (this.deviceName.includes('ESB')) {
      name = this.deviceName.replace('ESB_', '')
    } else {

      const firstUnderscoreIndex = this.deviceName.indexOf("_");
      name = this.deviceName.substring(firstUnderscoreIndex + 1);

    }
    if (!name) name = this.deviceName
    try {
      const res: any = await new Promise((resolve, reject) => {
        this.service.QueryMonitorRoomDeviceStatusData(this.themeId, name).subscribe((res: any) => {
          resolve(res)
        }, (error: any) => {
          reject(error)
        })
      })
      this.devieDetail.equipmentName = res.equipName
      this.devieDetail.orgName = res.orgName
      this.devieDetail.manufacturer = res.manufacturer
      this.devieDetail.signalSystemName = res.signalSystemName
      this.devieDetail.equipmentTypeName = res.equipmentTypeName
      this.devieDetail.modelId = res.modelId

      const data: any = await new Promise((resolve, reject) => {
        this.service.QueryDeviceDataMonitor(this.themeId, name).subscribe((res) => {
          resolve(res)
        }, (error: any) => {
          reject(error)
        })
      })

      this.deviceMonitor = data.map((item: any) => {
        let currentValue = item.currentValueRemark

        if (currentValue == null) {
          currentValue = item.currentValue
        }
        return {
          pointName: item.pointName,
          currentValueRemark: currentValue
        }
      })
    } catch (error) {
      console.log('接口请求出错', error);

    }
  }

  deviceDetailsMoreJump() {
    const queryParams = { line: this.lineId }
    this.router.navigate(['/intelligent/equipment/equ-info'], { queryParams });
  }

}

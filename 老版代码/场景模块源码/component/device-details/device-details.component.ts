import {
  Component,
  OnInit,
  Output,
  EventEmitter,
  Input,
  OnChanges,
} from '@angular/core';

import { SimpleChanges } from '@angular/core';
import { AlarmItem } from '../../scripts/three/utils/type';

import { ModalHelper, SettingsService } from '@delon/theme';
import { AnyARecord } from 'dns';
import { NzModalService } from 'ng-zorro-antd/modal';
import { AlarmHandleDialogComponent } from 'src/app/routes/intelligent/alarm/base-components/alarm-handle/alarm-handle.component';

@Component({
  selector: 'app-device-details',
  templateUrl: './device-details.component.html',
  styleUrls: ['./device-details.component.scss'],
})
export class MonitoringDeviceDetailsComponent implements OnInit {
  @Input() message: any = {}
  @Output() deviceStatusChange: EventEmitter<any> = new EventEmitter();

  loading: boolean = false;

  constructor(
    private ngModal: ModalHelper,
    private modalSrv: NzModalService
  ) { }

  ngOnInit(): void {
  }

  onTurnOff() {
    // 触发关闭设备事件
    this.deviceStatusChange.emit('turnOff');
  }

  // 调用二维组件报警处理
  onDealAlarm(item) {
    this.modalSrv.create({
      nzTitle: '报警处理',
      nzContent: AlarmHandleDialogComponent,
      nzWidth: "calc(100vw - 80px)",
      nzFooter: null,
      nzStyle: {
          top: '10px',
      },
      nzComponentParams: {
          alarmId: item.id,
          action: (item.alarmHandleStatus === "0" ? "edit" : "view")
      },
    })

    this.onTurnOff()
  }
}

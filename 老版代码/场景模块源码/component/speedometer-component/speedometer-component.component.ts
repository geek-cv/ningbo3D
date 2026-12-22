import { Component, OnInit, Input, Output, OnChanges, OnDestroy, EventEmitter } from '@angular/core';
import { SimpleChanges } from '@angular/core';

import { MonitoringService } from '../../../services/monitoring.service';

@Component({
  selector: 'app-speedometer-component',
  templateUrl: './speedometer-component.component.html',
  styleUrls: ['./speedometer-component.component.scss'],
})
export class MonitoringSpeedometerComponentComponent implements OnInit, OnChanges, OnDestroy {
  @Input() topic = {
    lineId: '',
    trainName: ''
  };

  @Input() dmiStation = {
    speed: '',
    NextStation: '',
    Destination: '',
    serviceNum: '',
    TrainNum: ''
  }

  constructor(
    private service: MonitoringService,
  ) {

  }

  ngOnInit(): void {

  }

  ngOnChanges(changes: SimpleChanges) {

  }

  ngOnDestroy() {

  }
}

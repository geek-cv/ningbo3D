import { Component, OnInit, Input, OnChanges } from '@angular/core';
import { SimpleChanges } from '@angular/core';
@Component({
  selector: 'app-loading-component',
  templateUrl: './loading.component.html',
  styleUrls: ['./loading.component.scss'],
})
export class SceneLoadingComponent implements OnInit, OnChanges {
  @Input() percent: number = 0
  circleRight = null
  circlLeft = null
  constructor() { }

  setPercent() {
    if (this.percent <= 50) {
      if (this.circleRight && this.circlLeft) {
        this.circleRight.style.transform =
          'rotate(' + this.percent * 3.6 + 'deg)';
      }
    } else {
      if (this.circleRight && this.circlLeft) {
        this.circleRight.style.transform = 'rotate(0deg)';
        this.circleRight.style.background = '#2b6ac7';
        this.circlLeft.style.transform =
          'rotate(' + (this.percent - 50) * 3.6 + 'deg)';
      }
    }
  };

  ngOnInit(): void {
    this.circleRight = document.getElementById('circle_right')!
    this.circlLeft = document.getElementById('circle_left')!
    this.setPercent();
  }

  ngOnChanges(changes: SimpleChanges): void {
    this.setPercent()
  }

}

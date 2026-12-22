import { resolve } from 'dns';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ModelInfo } from '../../room/types';
import { config } from '../../room/config';
import gsap from "gsap";
import { ThisReceiver } from '@angular/compiler';
import { Subject } from 'rxjs';


class Three {
    public container: HTMLElement;
    public scene: THREE.Scene;
    public scene2: THREE.Scene; 
    public camera: THREE.PerspectiveCamera;
    public renderer: THREE.WebGLRenderer;
    public controls: OrbitControls;
    public modelCache: { [key: string]: THREE.Object3D } = {};
    public raycaster: THREE.Raycaster;
    public mouse: THREE.Vector2;
    public selectedModel: THREE.Object3D | null = null;
    public maskMaterial: THREE.ShaderMaterial;
    public roof: THREE.Group | null = null;
    public modelGroup: THREE.Group | null = new THREE.Group();
    public loader = new GLTFLoader();
    public deviceModels: { [key: string]: THREE.Group } = {};
    public boxGroup: THREE.Group | null = new THREE.Group();
    public boxHelper: THREE.Box3Helper | null = null;
    public mouseHandlerData: THREE.Object3D | null = null;
    public mouseClickData: THREE.Object3D | null = null;
    public cabinetDeltaYAccumulated = 0
    public popGroup:  THREE.Group | null = new THREE.Group();
    public mask1: THREE.Mesh | undefined; //一层级遮罩蒙版
    public popCabinet: THREE.Object3D | null//弹出的机柜

    public subject = new Subject()
    public clickTimer = 0
    public isDoubleClick = false
    constructor(container: HTMLElement) {

        this.scene = new THREE.Scene();
        this.scene2 = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(60, container.clientWidth / container.clientHeight, 0.1, 10000);
        this.container = container; 
           // 创建渲染器
        this.renderer = new THREE.WebGLRenderer({ antialias: true });
        this.renderer.autoClear = false;
        this.renderer.setSize(container.clientWidth, container.clientHeight);
        container.appendChild(this.renderer.domElement);

        this.controls = new OrbitControls(this.camera, this.renderer.domElement);

        this.camera.position.set(0, 10, 30);
        this.controls.update();

        this.raycaster = new THREE.Raycaster();
        this.mouse = new THREE.Vector2();

        this.initMaskMaterial();
        this.animate();
        this.initBoxHelper()
     

    }

    /**
     * 初始化一个BoxHelper对象，并隐藏显示
     */
    initBoxHelper(){
        const box = new THREE.Box3();
        box.setFromCenterAndSize(new THREE.Vector3(1, 1, 1), new THREE.Vector3(1, 1, 1));
        this.boxHelper =new THREE.Box3Helper(box, 0xffff00);
        this.boxHelper.visible =false
        this.scene.add( this.boxHelper);
    }

    // 设置相机的位置
    setCameraPosition(x: number, y: number, z: number) {
        this.controls.object.position.set(x, y, z);
    }
        // 视角控制
    viewingAngleControl() {
        this.controls.screenSpacePanning = false;
        this.controls.enableDamping = true; // 启用阻尼感
        this.controls.minPolarAngle = Math.PI / 6;
        this.controls.maxPolarAngle = Math.PI / 2.001;
    }

    public animate() {
        requestAnimationFrame(() => this.animate());
        this.controls.update();
        this.renderer.render(this.scene, this.camera);
        this.renderer.clearDepth();
        this.renderer.render(this.scene2, this.camera);
        this.renderer.clearDepth();
    }

    public initMaskMaterial() {
      // 增加蒙层
      const geometry = new THREE.PlaneGeometry(40, 40);
      const material = new THREE.MeshBasicMaterial({
        color: 0x000000,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.4,
      });
  
      this.mask1 = new THREE.Mesh(geometry, material);
    }


    /**
     * 鼠标浮动时间，
     * 当鼠标浮动上去，没有监测到mesh的根元素时，不显示。
     * 当鼠标浮动上去，监测到mesh的根元素，且根元素不是上次的元素时，重新设置包络盒位置，显示boxHelper
     * @param event 
     */
    public onMouseOver(event: MouseEvent){
        let node  = this.eventHandler(event)
        if(node &&  node != this.mouseHandlerData){    
            this.boxHelper.visible = true
            this.generateBoundingBox(node)
            this.mouseHandlerData = node
        }   
        if(!node) {
            this.boxHelper.visible = false
            this.mouseHandlerData = null
        }   
    }
    /**
     * 双击处理过程 
     * 当有记录单机物体和弹出的机柜时，处理双击时弹出机柜删除    
     * @param event 
     */
    public dbclickEvent(event:MouseEvent){
        if(this.mouseClickData && this.popCabinet){
            this.mouseClickData.visible = true
            while (this.scene2.children.length > 0) {
                this.scene2.remove(this.scene2.children[0]);
            }
            this.popCabinet = null 
            this.cabinetDeltaYAccumulated = 0
            this.controls.enabled= true
        }
    }

    /**
     * 
     * @param event 
     */
    public onMouseUp(event:MouseEvent){
        const currentTime = new Date().getTime();
        // 如果当前时间和上次点击时间之间的差小于200毫秒，
        // 则认为这是一个双击事件
        if (currentTime - this.clickTimer < 200) {
            this.isDoubleClick = true
            this.dbclickEvent(event) 
            setTimeout(() => {
                this.isDoubleClick = false
            }, 200)       
        } else {
            setTimeout(() => {
               if(!this.isDoubleClick){
                    this.isDoubleClick = false
                    this.clickEvent(event)
                }
            }, 200)      
        }
    // 更新计时器为当前时间
        this.clickTimer = currentTime;
    }

    public clickEvent(event: MouseEvent) {
        if(!this.popCabinet){
            this.mouseClickData = null
        }
        let model  = this.eventHandler(event)
        if(model && !this.popCabinet){
            this.controls.enabled= false
            this.mouseClickData = model
            model.visible = false    
            const cameraPosition = this.controls.object.position.clone();
            // 拿到垂直于屏幕的朝向
            const cameraDirection = new THREE.Vector3(0, 0, -1);
            cameraDirection.applyQuaternion(this.controls.object.quaternion);

            // 获得一个垂直与屏幕长度为10方向为负的点
            const maskPosition = cameraPosition.clone().add(cameraDirection.clone().multiplyScalar(10));
            const cabinetPosition =  cameraPosition.clone().add(cameraDirection.clone().multiplyScalar(3));
            //增加蒙版
            this.addMask(this.scene2, maskPosition)
            this.addCabinet(this.cloneObject(model), this.scene2, cabinetPosition)    
        }
    }


    public wheelEvent(event){
        if(this.popCabinet){
            this.cabinetDeltaYAccumulated += event.deltaY * 0.001;
            if (this.cabinetDeltaYAccumulated > 0.3) {
              this.cabinetDeltaYAccumulated = 0.3;
            } else if (this.cabinetDeltaYAccumulated < -2) {
              this.cabinetDeltaYAccumulated = -2;
            }
            let scale = 1 - this.cabinetDeltaYAccumulated;
            this.popCabinet!.scale.set(scale, scale, scale);
        }

    }



    public addCabinet(model:THREE.Object3D, scene:THREE.Scene, targetPosition:THREE.Vector3):THREE.Object3D {
            model.visible = true
            model.position.setLength(0);
            model.rotation.set(0, 0, 0, "XYZ");
            model.scale.set(1, 1, 1);

            let center = this.getModelCenter(model)

            const group = new THREE.Group();
            group.position.copy(model.position);
            group.add(model);
            group.position.add(center);
            model.position.sub(center);
            this.applyQuaternionRotation(
                group!,
                this.controls.object.quaternion,
                0.5
                );  

             gsap.to(group.position, {
                x: targetPosition.x,
                y: targetPosition.y,
                z: targetPosition.z,
                duration: 0.5,
            });  
            scene.add(group);
            this.subject.next(model)
            this.popCabinet = model 
            return model
    }



    public addMask(scene:THREE.Scene, targetPosition:THREE.Vector3 ){   
        this.mask1?.position.set(targetPosition.x, targetPosition.y, targetPosition.z)     
        this.applyQuaternionRotation(
            this.mask1!,
            this.controls.object.quaternion,
            0
          );
        scene.add(this.mask1)
        this.addSceneLight(scene, 2, 1)
    }



    // 克隆对象（可选不克隆材质）
    public cloneObject(object: THREE.Object3D, cloneMaterial = true) {
        const modelClone = object.clone(); 
        if (cloneMaterial) {
        modelClone.traverse((node) => {
            if (node instanceof THREE.Mesh) {
            node.material = node.material.clone();
            }
        });
        }
        return modelClone;
    }
 

    // 应用四元数旋转
    public applyQuaternionRotation(
        model: THREE.Object3D,
        cameraQuaternion: THREE.Quaternion,
        time: number
    ) {
        const from = { t: 0, quaternion: new THREE.Quaternion() };
        const to = { t: 1, quaternion: new THREE.Quaternion() };
        from.quaternion.setFromEuler(model.rotation);
        to.quaternion.copy(cameraQuaternion);
        const currentQuaternion = new THREE.Quaternion();
        gsap.to(from, {
        t: to.t,
        duration: time,
        onUpdate() {
            currentQuaternion.slerpQuaternions(
            from.quaternion,
            to.quaternion,
            from.t
            );
            model.rotation.setFromQuaternion(currentQuaternion);
            // 设置蒙版朝向
        },
        });
    }
    /**
     * 检测鼠标所在位置的根元素
     * @param event 
     * @returns 
     */
    eventHandler(event: MouseEvent): THREE.Group | null{
        this.mouse.x = (event.offsetX / this.container.clientWidth) * 2 - 1;
        this.mouse.y = -(event.offsetY / this.container.clientHeight) * 2 + 1; 
        const distanceX = Math.abs(event.offsetX - this.mouse.x);
        const distanceY = Math.abs( event.offsetY - this.mouse.y);
        if (distanceX > 5 || distanceY > 5) {
            this.raycaster.setFromCamera(this.mouse, this.camera);
            const intersects = this.raycaster.intersectObjects(this.scene.children.find(s => s.type === 'Group').children, true);
            if (intersects.length > 0) {
                const selectedModel = intersects[0].object;
            return this.findRouteByMesh(selectedModel)
            }
            return null
        }
        return null   
    }

    /**
     * 指定一个mesh,查找needBox的根元素
     * @param mesh 
     * @returns 
     */
    findRouteByMesh(mesh: THREE.Object3D): THREE.Group | null {
        const userData = mesh.parent.userData as ModelInfo;
        if(mesh.parent && userData.needBox)  {
            return mesh.parent as THREE.Group
        }
        if(mesh.parent && mesh.parent.type === 'Group'){       
            return this.findRouteByMesh(mesh.parent as THREE.Object3D)     
        }
        return null

    }




    public focusOnModel(model: THREE.Object3D) {

        const boundingBox = new THREE.Box3().setFromObject(model);
        const center = new THREE.Vector3();
        boundingBox.getCenter(center);

        const distance = this.camera.position.distanceTo(center);
        const targetPosition = center.clone().add(new THREE.Vector3(0, 0, distance * 2));

        this.camera.position.copy(targetPosition);
        this.camera.lookAt(center);
        this.controls.target.copy(center);
        this.controls.update();
    }


    public addLight() {
        const light = new THREE.DirectionalLight(0xffffff, 1);
        light.position.set(1, 1, 1);
        this.scene.add(light);
    }
    // 添加背景
    public addBackground(name: string, showSky: boolean = false) {
        const textureLoader = new THREE.TextureLoader();
       const  envTexture = textureLoader.load('/assets/three/HDRI/' + name + '.jpg');
        envTexture.mapping = THREE.EquirectangularReflectionMapping;
        envTexture.colorSpace = THREE.SRGBColorSpace;
        if (showSky) {
            this.scene.background = envTexture;
            this.scene.fog = new THREE.FogExp2(0x3c5384, 0.00055);
        } else {
            this.scene.environment = envTexture;
        }
    }
    public addPlane(width: number, height: number, segments: number) {
        const geometry = new THREE.PlaneGeometry(width, height, segments, segments);
        const material = new THREE.MeshBasicMaterial({ color: 0x00ff00, side: THREE.DoubleSide });
        const plane = new THREE.Mesh(geometry, material);
        this.scene.add(plane);
    }

    public addAxesHelper(size: number) {
        const axesHelper = new THREE.AxesHelper(size);
        this.scene.add(axesHelper);
    }




    // 加载多个模型文件的方法
    public async loadMultipleModels(models:ModelInfo[], parentModel?: ModelInfo, modelGroup?:THREE.Group){
        for(let model of models){
            let modelObject = this.modelCache[model.modelName] as THREE.Group     
            if(!modelObject){ //该模型不存在缓存，需要实时加载模型
                this.modelCache[model.modelName] = await this.loadModel(model, parentModel, modelGroup)
            }else{
                //该模型存在缓存，按原有的json场景文件，找到他的父元素，加载在父元素之下。如何没有父元素，则自己就是父元素，加载在根元素之下
                if(parentModel){
                    modelGroup = this.modelGroup.getObjectById(parentModel.id) as THREE.Group               
                    modelGroup.add(this.cloneFromModel(model,modelObject,parentModel))                                   
                }else{
                    this.modelGroup.add(this.cloneFromModel(model,modelObject))
                }
            }   
        }
    } 
    /**
     * 加载单个模型文件，按原有的json场景文件，找到他的父元素，加载在父元素之下。如何没有父元素，则自己就是父元素，加载在根元素之下
     * @param model 
     * @param modelGroup 
     * @returns 
     */
    loadModel(model:ModelInfo,parentModel:ModelInfo|null,modelGroup?:THREE.Group): Promise<THREE.Group>    {
        return new Promise((resolve, reject) => {
            new GLTFLoader().load(model.modelPath, (gltf) => {
                const sceneModel = gltf.scene;
                if(parentModel && parentModel.id){
                    modelGroup = this.modelGroup.getObjectById(parentModel.id) as THREE.Group     
                    modelGroup.add(this.cloneFromModel(model, sceneModel, parentModel))
                }else{
                    this.modelGroup.add(this.cloneFromModel(model,sceneModel))
                }
                resolve(sceneModel)         
            })
        })
    }

   

    /**
     * 从加载完的模型orignalModel中获得图形信息，克隆，将model信息设置给克隆出的newModel的userData
     * 同时，判断模型是否是机柜、板卡、房屋、屋顶等，做一些特殊处理
     * 是机柜和办卡的数据放进this.deviceModel
     * 房屋只渲染正面
     * 屋顶需要将屋顶抬高位置。隐藏也可达到效果，但是在数据浮动检测鼠标检测到的物体时，识别的是屋顶，不是机柜。
     * @param model 
     * @param orignalModel 
     * @returns 
     */
    cloneFromModel(model:ModelInfo,orignalModel:THREE.Group, parentModel?:ModelInfo){
        let newModel = new THREE.Group()
        newModel = orignalModel.clone(true)
        if(model.modelName.includes(config.modelName.cardName) ){
            newModel.traverse((node) => {
                if (node instanceof THREE.Mesh) {
                  node.material = node.material.clone();
                }
              });
         }
         if(model.modelName.includes(config.modelName.roomName) ){
            newModel.traverse((node) => {
                if (node instanceof THREE.Mesh) {
                    node.material.side = THREE.FrontSide;
                }
              });
         }

         if(model.modelName.includes(config.modelName.cabinetName) ){
            this.deviceModels[model.name] =newModel
         }

         if(model.modelName.includes(config.modelName.cardName) ){
            this.deviceModels[parentModel.name].add(newModel) 
         }

         newModel.position.set(...model.position)
         const [x, y, z] = model.rotation;
         newModel.rotation.set(x, y, z)
         newModel.scale.set(...model.scale);
        
         if(model.name.includes(config.modelName.roofName)){
            this.roof = newModel
            this.roof.visible=false;
            this.roof.position.y =2000          
         }
         model.id = newModel.id
         newModel.userData = model
         return newModel
    }


    creatBoxForDevices(){
        for(let key in this.deviceModels){
            let model = this.deviceModels[key];
           this.addBoxToGroup(model,model)
        
        }
    }


    createBoxForCards(){
        for(let key in this.deviceModels){
            let parentModel = this.deviceModels[key]
            if(parentModel.children && parentModel.children.length>0){
                let children = parentModel.children.filter(c => c.userData?.needBox)
                for(let child of children){
                    let data = child.userData
                    if(data.modelName!=null && data.modelName.includes(config.modelName.cardName) && data.code!=''){  
                        this.addBoxToGroup(child,parentModel)      
                    }
                }
            } 
        }
    }

    addBoxToGroup(model:THREE.Object3D, parentModel:THREE.Group)  {
        const box = this.generateTransparentBoundingBox(model)     
        //box从世界坐标转换成局部局部坐标
        const newLocalPosition = parentModel.worldToLocal(box.position.clone());
        box.position.copy(newLocalPosition);
        parentModel.add(box)    
    }

    /**
     * 改变状态，状态加载
     * @param mesh 
     * @param stateValue 
     */
    public changeState(mesh: THREE.Mesh, stateValue: any):void{
        //改变位置
        const px = stateValue.position[0];
        const py = stateValue.position[1];
        const pz = stateValue.position[2];
        gsap.to(mesh.position, { x: px, y: py, z: pz });
        //改变旋转
         const rx = THREE.MathUtils.degToRad(stateValue.rotation[0]);
         const ry = THREE.MathUtils.degToRad(stateValue.rotation[1]);
         const rz = THREE.MathUtils.degToRad(stateValue.rotation[2]);
         gsap.to(mesh.rotation, { x: rx, y: ry, z: rz });
         //改变颜色
         const material = mesh.material as THREE.MeshStandardMaterial;
         const r = stateValue.color[0] / 255;
         const g = stateValue.color[1] / 255;
         const b = stateValue.color[2] / 255;
         material.color.setRGB(r, g, b); 
         mesh.visible = stateValue.visible  

    }
    
    public addSceneLight(scene: THREE.Scene, dir: number = 1, amb: number = 0.3) {
        // 半球光源
        const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444);
        hemiLight.position.set(0, 300, 0);
        // 平行光
        const dirLight1 = new THREE.DirectionalLight(0xffffff, dir);
        dirLight1.position.set(20, 500, 50);
        dirLight1.castShadow = true; // 产生阴影
        const dirLight2 = new THREE.DirectionalLight(0xffffff, dir);
        dirLight1.position.set(-20, 500, -50);
        dirLight1.castShadow = true; // 产生阴影
        // 环境光
        const ambLight = new THREE.AmbientLight(0xffffff, amb);
        scene.add(hemiLight);
        scene.add(dirLight1);
        scene.add(dirLight2);
        scene.add(ambLight);
    }
    

    public getModelSize(model: THREE.Object3D): { width: number, height: number, depth: number } {
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        box.getSize(size);
        return {
            width: size.x,
            height: size.y,
            depth: size.z
        };
    }

    public generateBoundingBox(model: THREE.Object3D): void {
        const box = new THREE.Box3().setFromObject(model);
        this.boxHelper.box =box
    }

    public getModelCenter(model: THREE.Object3D): THREE.Vector3 {
        const box = new THREE.Box3().setFromObject(model);
        const center = new THREE.Vector3();
        box.getCenter(center);
        return center;
    }

    public generateTransparentBoundingBox(model: THREE.Object3D ): THREE.Group {
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        box.getSize(size);
        const center = new THREE.Vector3();
        box.getCenter(center);

        const geometry = new THREE.BoxGeometry(size.x, size.y, size.z);
        const material = new THREE.MeshBasicMaterial({
            color: 0xcd5c5c,
            transparent: true,
            opacity: 0.45
        });
        const boundingBox = new THREE.Mesh(geometry, material);
        boundingBox.position.copy(center);

         const group = new THREE.Group();
        group.add(boundingBox); 
        group.userData = model.userData;
        group.userData.box = true
        return group;
    }

    public changeBoundingBoxColor(modelName: string, status: string): void {
        this.scene.traverse((child) => {
            if (child instanceof THREE.Group && child.userData.modelName === modelName) {
                child.children.forEach((mesh) => {
                    if (mesh instanceof THREE.Mesh && mesh.material instanceof THREE.MeshBasicMaterial) {
                        switch (status) {
                            case 'normal':
                                mesh.material.color.set(0x00ff00);
                                break;
                            case 'warning':
                                mesh.material.color.set(0xffa500);
                                break;
                            case 'error':
                                mesh.material.color.set(0xff0000);
                                break;
                            default:
                                mesh.material.color.set(0x00ff00);
                                break;
                        }
                    }
                });
            }
        });
    }
}

export default Three;

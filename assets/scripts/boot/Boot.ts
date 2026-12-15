import {
    _decorator,
    Color,
    Component,
    Graphics,
    HorizontalTextAlignment,
    Label,
    Node,
    UITransform,
    VerticalTextAlignment,
} from 'cc';

const { ccclass } = _decorator;

const BACKGROUND = new Color(11, 16, 32, 255);
const ENERGY = new Color(84, 230, 255, 255);
const TEXT = new Color(234, 242, 255, 255);

/**
 * Stage 0 entry. Draws a portrait title plate on the 720×1280 canvas.
 * Gameplay, enemies, shockwaves, scores, and ads are not implemented.
 */
@ccclass('Boot')
export class Boot extends Component {
    onLoad(): void {
        const ui = this.getComponent(UITransform);
        if (!ui) {
            throw new Error('Boot requires a UITransform sized to the design resolution.');
        }
        const width = ui.contentSize.width;
        const height = ui.contentSize.height;
        console.log(`[OVERKILL] stage 0 boot ${width}x${height}`);

        this.addPlate(width, height);
        this.addRing('CoreRing', 78, 6);
        this.addRing('CoreHalo', 108, 2);
        this.addLabel('Title', 'OVERKILL', 0, 250, 72, 84, ENERGY);
        this.addLabel('Subtitle', '过载', 0, 160, 36, 44, TEXT);
        this.addLabel('Resolution', '720 × 1280   fitWidth', 0, -520, 22, 28, TEXT);
    }

    private addPlate(width: number, height: number): void {
        const node = this.makeNode('Background', width, height, 0, 0);
        const graphics = node.addComponent(Graphics);
        graphics.fillColor = BACKGROUND;
        graphics.rect(-width / 2, -height / 2, width, height);
        graphics.fill();
    }

    private addRing(name: string, radius: number, lineWidth: number): void {
        const node = this.makeNode(name, 240, 240, 0, 40);
        const graphics = node.addComponent(Graphics);
        graphics.strokeColor = ENERGY;
        graphics.lineWidth = lineWidth;
        graphics.circle(0, 0, radius);
        graphics.stroke();
    }

    private addLabel(
        name: string,
        text: string,
        x: number,
        y: number,
        fontSize: number,
        lineHeight: number,
        color: Color,
    ): void {
        const node = this.makeNode(name, 680, lineHeight + 8, x, y);
        const label = node.addComponent(Label);
        label.string = text;
        label.fontSize = fontSize;
        label.lineHeight = lineHeight;
        label.color = color;
        label.horizontalAlign = HorizontalTextAlignment.CENTER;
        label.verticalAlign = VerticalTextAlignment.CENTER;
        label.useSystemFont = true;
    }

    private makeNode(name: string, width: number, height: number, x: number, y: number): Node {
        const node = new Node(name);
        node.layer = this.node.layer;
        node.setPosition(x, y, 0);
        this.node.addChild(node);
        const ui = node.addComponent(UITransform);
        ui.setContentSize(width, height);
        return node;
    }
}

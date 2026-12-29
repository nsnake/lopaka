<template>
    <div>
        <div class="text-lg pb-2">{{ $t('shortcuts.title') }}</div>
        <div class="text-xs flex flex-col gap-1 text-gray-300">
            <p>
                <kbd class="kbd kbd-xs bg-base-300">SHIFT</kbd>
                +
                <kbd class="kbd kbd-xs bg-base-300">←</kbd>
                <kbd class="kbd kbd-xs bg-base-300">→</kbd>
                <kbd class="kbd kbd-xs bg-base-300">↑</kbd>
                <kbd class="kbd kbd-xs bg-base-300">↓</kbd>
                — {{ $t('shortcuts.move10px') }}
            </p>
            <p>
                <kbd class="kbd kbd-xs bg-base-300">CTRL</kbd>
                +
                <kbd class="kbd kbd-xs bg-base-300">↑</kbd>
                <kbd class="kbd kbd-xs bg-base-300">↓</kbd>
                — {{ $t('shortcuts.reorderLayers') }}
            </p>
            <p>
                <kbd class="kbd kbd-xs bg-base-300">CTRL</kbd>
                +
                <kbd class="kbd kbd-xs bg-base-300">C</kbd>
                /
                <kbd class="kbd kbd-xs bg-base-300">V</kbd>
                /
                <kbd class="kbd kbd-xs bg-base-300">X</kbd>
                — {{ $t('shortcuts.copyPasteCut') }}
            </p>
            <p>
                <kbd class="kbd kbd-xs bg-base-300">CTRL</kbd>
                +
                <kbd class="kbd kbd-xs bg-base-300">A</kbd>
                — {{ $t('shortcuts.selectAll') }}
            </p>
            <p>
                <kbd class="kbd kbd-xs bg-base-300">CTRL</kbd>
                +
                <kbd class="kbd kbd-xs bg-base-300">Z</kbd>
                — {{ $t('shortcuts.undo') }}
            </p>
            <p>
                <kbd class="kbd kbd-xs bg-base-300">CTRL</kbd>
                +
                <kbd class="kbd kbd-xs bg-base-300">SHIFT</kbd>
                +
                <kbd class="kbd kbd-xs bg-base-300">Z</kbd>
                — {{ $t('shortcuts.redo') }}
            </p>
            <p>
                <kbd class="kbd kbd-xs bg-base-300">CTRL</kbd>
                +
                <kbd class="kbd kbd-xs bg-base-300">+</kbd>
                /
                <kbd class="kbd kbd-xs bg-base-300">-</kbd>
                — {{ $t('shortcuts.zoomInOut') }}
            </p>
            <p>
                <kbd class="kbd kbd-xs bg-base-300">SHIFT</kbd>
                +
                <kbd class="kbd kbd-xs bg-base-300">CLICK</kbd>
                — {{ $t('shortcuts.multiSelect') }}
            </p>
            <p>
                <kbd class="kbd kbd-xs bg-base-300">ESC</kbd>
                — {{ $t('shortcuts.resetSelection') }}
            </p>
            <p>
                <kbd class="kbd kbd-xs bg-base-300">CTRL</kbd>
                +
                <kbd class="kbd kbd-xs bg-base-300">G</kbd>
                — {{ $t('shortcuts.groupLayers') }}
            </p>
            <p>
                <kbd class="kbd kbd-xs bg-base-300">CTRL</kbd>
                +
                <kbd class="kbd kbd-xs bg-base-300">SHIFT</kbd>
                +
                <kbd class="kbd kbd-xs bg-base-300">G</kbd>
                — {{ $t('shortcuts.ungroup') }}
            </p>
            <div class="text text-sm font-bold">{{ $t('shortcuts.resizing') }}</div>
            <p>
                {{ $t('shortcuts.hold') }}
                <kbd class="kbd kbd-xs bg-base-300">SHIFT</kbd>
                {{ $t('shortcuts.keepAspectRatio') }}
            </p>
            <p>
                {{ $t('shortcuts.hold') }}
                <kbd class="kbd kbd-xs bg-base-300">ALT</kbd>
                {{ $t('shortcuts.resizeFromCenter') }}
            </p>
            <div class="text text-sm font-bold">{{ $t('shortcuts.paint') }}</div>
            <p>
                {{ $t('shortcuts.hold') }}
                <kbd class="kbd kbd-xs bg-base-300">SHIFT</kbd>
                {{ $t('shortcuts.drawLine') }}
            </p>
            <p>
                <kbd class="kbd kbd-xs bg-base-300">RIGHT CLICK</kbd>
                — {{ $t('shortcuts.eraser') }}
            </p>
            <div class="text text-sm font-bold">{{ $t('shortcuts.polygonTriangle') }}</div>
            <p>
                <kbd class="kbd kbd-xs bg-base-300">CLICK</kbd>
                — {{ $t('shortcuts.placeVertices') }}
            </p>
            <p>
                <kbd class="kbd kbd-xs bg-base-300">DOUBLE CLICK</kbd> {{ $t('shortcuts.or') }} <kbd class="kbd kbd-xs bg-base-300">ESC</kbd>
                — {{ $t('shortcuts.finish') }}
            </p>
            <p>
                <kbd class="kbd kbd-xs bg-base-300">DOUBLE CLICK</kbd>
                — {{ $t('shortcuts.editVertices') }}
            </p>
        </div>
    </div>
</template>

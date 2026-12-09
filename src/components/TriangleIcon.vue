<template>
  <div id="aroundTriangle">
    <img :src="triangleSrc" alt="" />
  </div>
</template>

<script>
const TRIANGLE_ICON_PATH = `${import.meta.env.BASE_URL}front/triangle.svg`;

export default {
  name: 'TriangleIcon',
  data() {
    return {
      triangleSrc: TRIANGLE_ICON_PATH,
    };
  },
};
</script>

<style scoped>
#aroundTriangle {
  background-color: #f03;
  border-radius: 5px;
  width: 20px;
  height: 20px;
  display: inline-block;
  position: relative;
}

img {
  width: 50%;
  height: 50%;
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
}

.top {
  transform: rotate(0);
  transform-origin: center;
  margin-bottom: 5px;
  margin-left: 25px;
}

.bottom {
  transform: rotate(180deg);
  transform-origin: center;
}

.left {
  margin-right: 5px;
  transform: rotate(-90deg);
  transform-origin: center;
}

.right {
  margin-left: 5px;
  transform: rotate(90deg);
  transform-origin: center;
}
</style>

TESSER ?= tesser
NODE ?= node
BUILD_DIR := build

.PHONY: all check verify test build test-js clean

all: check verify test build test-js

$(BUILD_DIR):
	mkdir -p $(BUILD_DIR)

check:
	$(TESSER) check .

verify:
	$(TESSER) verify --human .

test:
	$(TESSER) test --target=llvm .
	$(TESSER) test --target=js .

build: | $(BUILD_DIR)
	$(TESSER) build --target=js --emit-dts -o $(BUILD_DIR)/tesser_react.mjs .

test-js: build
	$(NODE) tests/test_react_compat.mjs

clean:
	rm -rf $(BUILD_DIR)

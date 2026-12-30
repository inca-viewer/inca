@echo off
rem Runs Inca's private Python with every cache/temp dir pinned inside the inca folder and offline mode on.
rem Usage:  ai\ai-env.bat ai\inca_ai.py tts "Hello" out.wav
rem         ai\ai-env.bat ai\inca_ai.py stt in.wav
rem Keep in sync with pin_environment() in inca_ai.py and Set-IncaEnv in setup.ps1.
setlocal
set "V=%~dp0"
set "V=%V:~0,-1%"
for %%I in ("%V%\..") do set "INCA=%%~fI"
set "C=%V%\cache"
set "PYTHONPATH=" & set "PYTHONHOME=" & set "PYTHONSTARTUP=" & set "VIRTUAL_ENV=" & set "CONDA_PREFIX="
set "PYTHONNOUSERSITE=1"
set "PYTHONUSERBASE=%C%\pyuserbase"
set "PYTHONPYCACHEPREFIX=%C%\pycache"
set "HF_HOME=%C%\huggingface"
set "HF_HUB_CACHE=%C%\huggingface\hub"
set "HF_XET_CACHE=%C%\huggingface\xet"
set "HF_ASSETS_CACHE=%C%\huggingface\assets"
set "HF_DATASETS_CACHE=%C%\huggingface\datasets"
set "HF_HUB_OFFLINE=1"
set "TRANSFORMERS_OFFLINE=1"
set "HF_DATASETS_OFFLINE=1"
set "HF_HUB_DISABLE_TELEMETRY=1"
set "HF_HUB_DISABLE_IMPLICIT_TOKEN=1"
set "DO_NOT_TRACK=1"
set "TORCH_HOME=%C%\torch"
set "TORCHINDUCTOR_CACHE_DIR=%C%\torchinductor"
set "PYTORCH_KERNEL_CACHE_PATH=%C%\torch\kernels"
set "TRITON_CACHE_DIR=%C%\triton"
set "CUDA_CACHE_PATH=%C%\nv-computecache"
set "CUDA_CACHE_MAXSIZE=1073741824"
set "XDG_CACHE_HOME=%C%"
set "XDG_CONFIG_HOME=%C%\config"
set "XDG_DATA_HOME=%C%\data"
set "NUMBA_CACHE_DIR=%C%\numba"
set "MPLCONFIGDIR=%C%\matplotlib"
set "NLTK_DATA=%C%\nltk"
set "PIP_CACHE_DIR=%C%\pip"
set "PIP_CONFIG_FILE=NUL"
set "PIP_USER=0"
set "PIP_DISABLE_PIP_VERSION_CHECK=1"
set "LOCALAPPDATA=%C%\localappdata"
set "APPDATA=%C%\appdata"
set "HOME=%C%\home"
set "TMP=%V%\tmp"
set "TEMP=%V%\tmp"
set "TMPDIR=%V%\tmp"
set "ORT_LOGGING_LEVEL=3"
set "TOKENIZERS_PARALLELISM=false"
set "KMP_DUPLICATE_LIB_OK=TRUE"
for %%D in ("%TMP%" "%HF_HOME%" "%TORCH_HOME%" "%NUMBA_CACHE_DIR%" "%LOCALAPPDATA%" "%APPDATA%" "%HOME%") do if not exist "%%~D" mkdir "%%~D"
if not exist "%V%\ready" (
  echo Voice tools are not set up yet. Run ai\setup.bat first. 1>&2
  exit /b 3
)
"%INCA%\python\python.exe" %*
exit /b %ERRORLEVEL%
